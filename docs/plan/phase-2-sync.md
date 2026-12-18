# Phase 2 — Automatic sync

- [x] Migration: `api_tokens` (sha-256 hash only) + RLS
- [x] Settings → Data sources: create / revoke personal tokens (token shown once)
- [x] Edge function `supabase/functions/ingest-health`:
      bearer token → hash lookup → validate (steps 0–100k, sleep ≤ 16 h, date not in the future)
      → idempotent upsert on (user_id, date); updates `last_used_at`
- [x] Italian step-by-step guide for the iOS Shortcut + automation: `docs/guides/ios-shortcut.md`
- [x] Capacitor Android: `capacitor.config.ts`, `@capgo/capacitor-health`, `src/native/health.ts`
      - steps via **aggregate** query (no phone + watch double counting)
      - last sleep session → bedtime / wake time
      - sync on app open and on resume
- [x] Build instructions for the APK: `docs/guides/android-apk.md`
- [x] Android project (`android/`), minSdk 26, launcher icons + splash, privacy policy page for Health Connect
- [x] `./gradlew assembleDebug` builds `app-debug.apk` (7 MB; minSdk 26, target 36; READ_STEPS + READ_SLEEP; web assets + privacy policy bundled).
      Low-memory build: `./gradlew assembleDebug --no-daemon --max-workers=2 -Dorg.gradle.jvmargs="-Xmx1g" -Pkotlin.compiler.execution.strategy=in-process`
- [x] Tested on the Android 17 emulator: install, sign-up, demo group, Health Connect permission sheet
      (shows app name + privacy policy), "Connected" state, sync runs the aggregate steps + sleep queries without errors.
      Fixed during the test: `favicon.ico` broke service-worker precache in the app; raw "+00:00" device timezone;
      content scrolling under the transparent status bar.

- [x] Garmin Connect Personal API (`supabase/functions/garmin`, guide `docs/guides/garmin.md`):
      Settings → Garmin Connect card; the API key is checked with Garmin, stored AES-GCM encrypted in
      `garmin_secrets` (no RLS policy, server only); imports steps, floors, sleep and activities (→ workouts,
      idempotent via `external_id`). pg_cron calls it every 3 hours. Unit + RLS + stubbed smoke test only.

## Apple Health auto-sync — status 2026-12-16
Done in the app (unit tested, built, banner screenshotted in desktop Chrome, not on a phone):
`useAppleAutoSync` + `AppleSyncBanner`, no https callbacks from the Home Screen app,
guided automation setup in the Apple Health card. See `docs/guides/ios-shortcut.md`.

Open, blocked on evidence: why "Sync now" reports success but nothing changes with shortcut
release 4. The owner opens Winner from the Home Screen icon. Suspects, none confirmed:
(a) the saved `Winner-health.json` is not readable on no-input runs, so only the first run
(with the config as input) works, and that branch ends in `openurl` (Safari);
(b) the server receipt is advanced but values are skipped (manual entries) or unchanged;
(c) the x-success https callback lands in Safari, a different session from the Home Screen app.
Next: with read-only access to project `polaqebdiwycachxrdpb` (MCP `supabase-winner`,
needs `/mcp` login after a restart) read `api_tokens.last_used_at`, `daily_stats.*_source`
and the `ingest-health` logs around a Sync now. Then ship ONE new shortcut release
(RELEASE bump, `[NO-CONFIG]` alert instead of `openurl`, rebuild, test, re-sign, manifest hashes).
Signing uploads to a third-party API and publishing pushes to Pages: ask the owner first.

## Android native step counter — status 2026-12-18
Health Connect only has steps when another app (Garmin, Samsung Health, Fitbit...) writes them, so a plain
phone showed 0. The app now counts steps itself:
- `android/.../StepCounterPlugin.java` (Capacitor plugin `StepCounter`) + `StepSensor` + `StepLedger` + `StepSnapshotWorker`:
  `TYPE_STEP_COUNTER` (cumulative since boot) -> steps per local day in SharedPreferences. A WorkManager job
  reads it every ~15 min with the app closed. Handles reboots (boot count + counter going down). Needs the
  `ACTIVITY_RECOGNITION` runtime permission (asked from Settings -> Data sources -> Android).
- `src/native/health.ts` `syncHealth`: steps per day = higher of the phone counter and Health Connect
  (`src/domain/stepMerge.ts`); never lowers a higher Garmin value. Health Connect steps are now queried one
  local day at a time (exact day edges, also on DST days). Flights/sleep still come from Health Connect.
  Syncs on open, resume and every minute while the app is open.
- Source label is still `health_connect` in the DB (no migration); the UI says "Android".
- Tests: `StepLedgerTest` (JUnit, `./gradlew testDebugUnitTest`), `stepMerge.test.ts`, `health.test.ts`.
- Checked on the Android 17 emulator (demo build, not the real Supabase): plugin bridge, permission, seeded
  per-day totals reach the Today card as "Android", the 15-minute job is registered with WorkManager.

Not verified, needs a real phone: reading the real sensor (the emulator has no step counter), the job
actually running with the app closed, OEM battery killers.
Health Connect path checked on the emulator with step records at 23:45 and 00:10 Rome time: after granting through the
real in-app permission sheet, `queryAggregated` gives 3000 / 500 / 6700 for 16 / 17 / 18 Dec, and Sync now stores
3000 / 8765 / 6700 (phone ledger 2000 / 8765 / 4321, the higher wins). Granting with `adb shell pm grant` skips
Health Connect's own grant record and makes the aggregate come back empty (raw `readSamples` still works): always
grant through the app's sheet when testing.

Upload with the app closed (added 2026-12-18): the 15-minute job (`StepUploader`) POSTs the last 3 days of the phone
ledger to `ingest-health` with a `wfl_` token the app creates (`enableBackgroundUpload`, name `Android phone xxxx`, one
per install, toggle in Settings). Server side (migration `20261218120000_ingest_source.sql`, `validate.ts` `source`,
`context.ts` `version: 2`): `source: 'health_connect'` labels the rows Android and only raises the synced value; the
iPhone path is unchanged. The phone only turns the upload on when GET returns `version >= 2`, so it is safe before the
deploy. Tests: PGlite (`npm run test:db`), `validate.test.ts`, `health.test.ts`, Robolectric `StepSensorTest` (simulated
sensor events) and `StepUploaderTest` (real HTTP server), and a run on the emulator against a stand-in server.
Real time (2026-12-18, after testing on a Pixel 9 Pro: the sensor answers within ~60 ms of registering and the counter rose
+43/+87 steps while walking): `StepWatcher` keeps a listener on the counter and books each reading; `StepService` (foreground,
type `health`, notification "Counting your steps", restarted by `StepBootReceiver` after boot/update, toggle in Settings)
runs it all day and uploads 15 s after a reading (one upload per window); the plugin pushes a `steps` event to the page on
every reading while the app is open, `useLiveSteps` saves today's steps at most every 2 s (raise-only) and the Today card
shows "This phone N". The step counter is not a wake-up sensor: with the screen off readings arrive in batches.
DEPLOYED 2026-12-18 on the owner's go-ahead: `db push --remote` applied `20261218120000`, `functions deploy ingest-health` is
ACTIVE (version 6). Checked read-only: migration listed as applied, bad tokens still get 401. `version: 2` itself can only be
seen with a valid token, so the first Android phone to enable the upload is the real proof.

## Next — needs the owner
- Garmin: migration, function and cron are live (2026-11-19). Set `GARMIN_ENC_KEY` in the dashboard,
  then connect a real key and check the values (response shapes come from the Garmin Swagger docs, not from real data).
- Install the APK on the real phone and check that Garmin steps/sleep appear after "Sync now"
  (the emulator has no health data, so the value mapping was only unit-checked, not seen with real data).
- Create the Supabase project, then deploy and test `ingest-health` from the iPhone Shortcut.

Manual entry stays available for everybody.
