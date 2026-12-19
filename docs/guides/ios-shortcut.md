# Apple Health shortcut

## Status and installation

Winner now ships a signed, installable **Winner for Life sync.shortcut** in
`public/shortcuts/`. The owner has requested publication for testing on their iPhone.
The workflow is generated and tested with synthetic samples; native iPhone execution
has not yet been verified. `assets/shortcuts/manifest.json` records this explicitly.

Release 12 (signed 2026-12-19) fixes the step count and removes the key paste.
- Steps and stairs: release 11 sent the single source with the largest day total, so with an
  iPhone and a Watch it stayed below Health (7645 sent while Health showed more on 2026-12-19;
  delivery itself worked). Now, per clock hour, the source with the most counts, and the hours
  add up: the iPhone fills the hours the Watch missed, as Health's merge does.
  Health's own "Group By Day" sum would match exactly and be faster, but its wire format is not
  documented anywhere we could read, so it is not guessed.
- Personal shortcut: Settings → Apple Health → "Create install link" creates the automatic sync
  key and copies `functions/v1/apple-shortcut/Winner%20for%20Life%20sync.shortcut?key=…`.
  The `apple-shortcut` function checks the key (label `Apple Health automatic`), fills it into the
  generated template (`supabase/functions/apple-shortcut/template.ts`, no import question) and
  signs it with Shortcuty on every request. The key therefore reaches Shortcuty and appears in the
  link; the owner accepted this for a private app of a few friends. Deploy:
  `npx supabase functions deploy apple-shortcut --project-ref polaqebdiwycachxrdpb --no-verify-jwt`.
- The published file keeps the import question as a fallback ("The link shows an error?").
- Automations cannot be created by a link, and Home Screen web apps are not in the App trigger
  list (third-party reports; not verified on device): the card lists the screens to tap instead.
Not device-tested: the personal file opened from Safari, the hourly merge against Health.

Release 11 (signed 2026-12-19) adds automatic sync without files. The shortcut has one import
question ("Paste your automatic sync key") that fills its first Text action; the published file
leaves it empty, so it stays credential-free. Runs with input (Sync now) use the input as before;
runs without input (iPhone automations, the shortcut's icon) use the pasted key, or alert `[KEY]`
when there is none. The Get/Save File actions are gone: the read never worked on the owner's
iPhone and the save left a live key in a plain file. Automation runs with nothing to send for
today stop without an alert. The key has its own label, `Apple Health automatic`, so Sync now
(which prunes `Apple Health` keys) never revokes it; Settings → Apple Health → Automatic sync
creates it (a new one replaces the old) and lists the setup steps. Recommended trigger: Is Opened
for apps used often, because iOS does not let a locked iPhone read Health. Not device-tested:
the import question, silent automation runs.

Release 10 (signed 2026-12-19) makes Sync now faster. Release 9 worked on the owner's iPhone but
looped over every sample of a 3-day Health query once per server day (yesterday and today) and sent
both days. Release 10 sends **today only**: one pass over the samples, one POST, and a 2-day Health
query (enough for last night's sleep, which starts yesterday evening). The server still returns
both dates, so release 9 keeps working; the shortcut keeps the last one. Trade-off: steps walked
after the last Sync now of a day are never sent for that day. Not device-tested.

Release 9 (signed 2026-12-18) replaces release 8, which failed at once on the owner's iPhone with
"The selected location doesn't exist": the default Shortcuts folder does not exist there and Save
File cannot create it (same as release 1). Proven on that iPhone: a run with input always syncs;
Save File with the hand-made On My iPhone folder writes the file; Get File on it never reads it
back. So the design changed instead of guessing a fifth storage path:
- **Sync now passes the configuration as input every time.** The web app keeps no secret, so it
  creates a new Apple Health key per tap (`syncNow` in AppleHealthCard.tsx) and deletes the other
  Apple Health keys except the last one that delivered data (kept for the "Last received" status).
  Other labels (the Android upload key) are never touched.
- The shortcut is release 7 without the read-back alert (it would fire on every Sync now): one
  save and one read, both in the On My iPhone root (`Winner-health.json`). A run without input
  (the shortcut's own icon, an automation) shows "open Winner and tap Sync now ... [CONFIG 0]".
- Automatic sync on open is switched off (`useAppleAutoSync(user.id, false)`) and its setup
  section removed from the card, because it needs a run without input.
Device result 2026-12-18: Sync now with release 9 synced repeatedly without errors (server:
GET + POSTs 200, `daily_stats` updated, two Apple Health keys left). Follow-ups: the Today sync
icon now uses the same `prepareAppleSync` (it still ran without input and showed the
"[CONFIG 0]" alert), and a confirmed receipt fires `wfl:data-changed`, which makes every live
view reload (the return to Winner usually comes before the upload lands, and Realtime sleeps
in the background, so the numbers on screen stayed old). Turning automatic sync back on needs a Get File
that reads the saved file on that iPhone (e.g. Apple's exact `WFFile` from a hand-built,
iCloud-shared shortcut).

Release 8 (signed 2026-12-18) replaced release 7. Device result for release 7 (owner's iPhone):
the setup run sent the data, then the read-back right after Save File showed
`[CONFIG saved 0]`, and a later run without input showed `[CONFIG 0]`. Save File and Get File
with the same hand-made "On My iPhone" folder object, in the same foreground run, with no
permission prompt: the save wrote the file, the read returned nothing. So it is not a
permission or background problem; the hand-made folder object (no bookmark) is the suspect for
Get File. Release 8 drops `WFFile` / `WFFolder` and uses the Shortcuts app's default folder for
Save File and Get File (the documented way to keep a small config file; release 1 saved its
configuration in the default iCloud folder on this iPhone). A missing default folder makes Get
File throw, so every no-input run first saves a stub file (`Winner-folder.txt`) to create it.
Unverified on a device: that the default-folder read finds the file; that Save File can create the
default folder where none exists. If `[CONFIG saved 0]` appears again, the next steps are a
hand-built Save File + Get File test, copying Apple's exact `WFFile` object from an iCloud-shared
copy, or passing the configuration as input on each manual run (new token per run; does not
help the "Is Opened" automation). The old files at the root of On My iPhone are no longer read;
tap Try connection once after installing release 8.

Release 7 (signed 2026-12-18) replaces release 6, which made things worse on the owner's iPhone.
Device facts, 2026-12-18: iOS shows every `documentpicker.open` as "Get file from FOLDER at
path PATH"; release 6's second read ("direct file reference", `WFFile` with the file name as
`relativeSubpath`) was therefore read as a folder named Winner-health.json and raised the iOS
alert "The file doesn't exist" (not suppressed by `WFFileErrorIfNotFound`) whenever the first
read found nothing; the first read still returned 0 items; iOS asked "Allow ... to access your
file Winner-health.json?". A file at the root of On My iPhone is outside the Shortcuts app's own
folder, so each read needs that per-file approval, which a background run cannot give.
Release 7: one read only; the file now lives at `Shortcuts/Winner-health.json` (the
Shortcuts app's own folder, the same layout as a published working shortcut: LocalStorage
folder object + a `Shortcuts/...` path); no iOS error is possible on a miss, the alert ends
`[CONFIG N]`. The setup run (with input) reads the file back after sending the data and,
if it finds nothing, shows `[CONFIG saved 0]`, so a broken read shows up while Shortcuts is
in front. The old root file is no longer read: after installing release 7, tap Try connection
once to write the new file. Still not device-tested; whether the `Shortcuts/` folder is
created by Save File on a phone without one is unconfirmed (the code above reports it).

Release 6 (signed 2026-12-17) was meant to fix the next device failure. Install worked, the first run
(with input) synced end to end (GET + two POSTs, 200) and saved `Winner-health.json`
(content checked on the iPhone: valid JSON). Every later run without input showed
"Winner is not connected yet", although the Get File action showed `On My iPhone` and
`Winner-health.json` and a manual play gave the same alert. Cause not proven; the
"does not have any value" test on the File was the suspect. Release 6 counts the items
returned by Get File instead, and if the path read finds nothing it tries a second,
independent read (a direct file reference to the same file). If both find nothing the alert
ends with `[CONFIG path N file N]` (N = items found): a screenshot tells which read failed.
The saved file is unchanged, so no reconnect is needed: replace the shortcut and run it.

Release 5 (signed 2026-12-16, in `public/shortcuts/`) fixes the device failure
"No Key Provided / No key was provided to the Get Dictionary Value action", read from
the owner's iPhone on 2026-12-16. Sleep samples return an empty `Source`; the sleep pass
used it as a dictionary key, so any run with a sleep sample in the window aborted before
the first POST. That is why sleep never synced and why Connect on 12-09 sent nothing
(on 12-07/08 the window held no sleep samples). Changes:

- Sleep no longer uses `Source`: asleep intervals of all sources are unioned, so an
  iPhone and a Watch covering one night count once. (This replaces the "most asleep
  samples" source choice described under Data handling.) The sleep tail
  (session pick, ISO dates, rounding, POST with sleep fields) has never run on a device.
- Steps/flights group an empty `Source` under `Unknown` instead of aborting.
- The Health window is the last **3** days instead of 7: fewer samples to loop over.
  Three days still reach yesterday's start minus the 16 h overnight allowance.
- With no saved configuration the shortcut shows an alert instead of opening an https
  link, which opens Safari from the Home Screen app and would fire on every automation run.
- The simulator now raises on an empty dictionary key, and a regression test reproduces
  the device error on release 4.

The manifest briefly said release 5 while the served file was still the signed release 4,
so every install kept failing with the same alert (alerts from the shortcut itself are
titled "Winner • sync vN"; any other alert comes from iOS). `signed_from_sha256` now records
the unsigned hash the signing service received (its `input_sha256`), and a test requires it
to equal `source_sha256`: a rebuilt release that was not re-signed fails CI.

Updating from release 4: replace the shortcut; the saved configuration stays in
On My iPhone, so no reconnect is needed. Run Sync now once with Shortcuts in front so
iOS can ask for Health, file and network permissions; create the "Is Opened" automation
only after that run, because a background run cannot answer permission prompts.
A hand-entered steps/flights value is kept beside the synced one and the higher counts (see docs/plan/apple-health-sync.md); a hand-entered sleep is never overwritten.

Release 4 replaces the Health query's server-date predicate with the native
"Start Date is in the last 7 days" row (operator 1001, calendar unit 16).
Exact yesterday/today boundaries are still enforced before uploading; the broader
read does not import older days. Sample date operands are explicitly typed as dates.
Missing server days, zero Health samples, and samples excluded during processing
now have separate, versioned diagnostics. Sample counts stay in the on-device alert,
never in callback URLs. The deployed server source was checked against the local
receiver. The owner's empty-result failure has not been reproduced on an iPhone;
this query compatibility change still needs device confirmation.

Release 3 fixes native parameter serialization on the setup path: Match Text takes
`text`, not `WFText`; If subjects read from dictionaries are explicitly coerced to
Text/Number before comparison. Variable values in text/date fields use token strings.
It also uses the native rounding wire value `Ones Place` (shown as Integer in the UI)
and declares Shortcut Input usage. The 15 Python checks now include a pinned subset
of independently captured WorkflowKit metadata in
`scripts/fixtures/shortcut-native-parameters.json`, plus regression cases rejecting
the previous malformed fields. These checks are not an iPhone runtime.

There is no configuration file to install by hand. Connect passes account JSON to
Shortcut Input; the shortcut validates it, writes `Winner-health.json`, and then
reads Health. Running it directly before Connect follows the no-file branch back to
Settings. Replace the installed shortcut with the latest release, then tap Connect again
(not needed when upgrading from release 4 to 5: the saved file is kept).

Release 2 fixes the missing-location failure reported on the owner's iPhone. File
actions explicitly use the portable **On My iPhone** provider root, rather than the
implicit Shortcuts/iCloud folder. The download URL includes the release number so a
cached old file is not reused. Updating from release 1 requires reconnecting from
Winner. Publishing the website cannot update an installed shortcut.

User flow:

1. **Add Winner shortcut** (step `add`, then `connect`). A Home Screen app cannot hand a
   `.shortcut` file to iOS: navigating to it leaves a black preview with no way back,
   `window.open` a blank page, the share sheet offers no Shortcuts target (all seen on the
   owner's iPhone). So `shortcutInstallHref` (appleHealthSetup.ts) only returns a link when
   it is safe: the iCloud share link (`VITE_APPLE_HEALTH_SHORTCUT_URL`, any context) or the
   bundled file in a Safari tab. Home Screen app without an iCloud link: the button is
   **Copy install link** (the absolute file address); paste it in Safari and tap Add
   Shortcut. The setup step moves to `connect` on that tap, so Try connection waits in Winner.
   Confirm **Add Shortcut** in Apple's app. Delete or replace any older copy: the run URL
   calls the shortcut by name, so a leftover "Winner for Life sync" would still run.
   Do not use the play button to set up.
   Not verified on a device: how an iCloud link behaves when tapped inside the Home Screen
   app (Shortcuts opens directly, or an in-app page with a Done button).
2. Return to Winner and tap **Try connection**. Approve the Health, file and
   network permissions. No keys, addresses, account fields, or action editing.
   There is no "I already added it" shortcut: Connect is only offered after step 1, and
   Disconnect / "Connect this iPhone again" return to step 1.
3. The shortcut returns to Winner. **Connected** appears only after a real data receipt.

The optional `VITE_APPLE_HEALTH_SHORTCUT_URL` / GitHub repository variable
`APPLE_HEALTH_SHORTCUT_URL` replaces the file download with a public iCloud share
link: the supported way to land on Apple's "Add Shortcut" screen, also for friends.
Create it once: install the bundled file in Safari, then in Shortcuts long-press
"Winner for Life sync" -> Share -> Copy iCloud Link; set the variable and run the Deploy
workflow. The link pins one release: update it whenever `APPLE_SHORTCUT_RELEASE` changes.
Leaving it empty uses the bundled file. Do not use an unsigned file or
`shortcuts://import-shortcut` (not in Apple's documentation; reports say non-iCloud URLs fail).

## Configuration

The app passes this JSON as URL-encoded Shortcut Input through Apple's
`shortcuts://x-callback-url/run-shortcut` route:

```json
{
  "version": 1,
  "endpoint": "https://polaqebdiwycachxrdpb.supabase.co/functions/v1/ingest-health",
  "token": "wfl_<64 lowercase hex characters>",
  "timezone": "Europe/Rome"
}
```

The signed public file contains **no user credentials**. Winner creates a personal
upload token and sends it directly to Shortcuts. The server keeps only its SHA-256 hash.
The shortcut validates the version, token shape and exact Winner endpoint, then saves
its configuration to `On My iPhone/Winner-health.json` without a file picker. Reconnecting
replaces that file. Runs without input read the same file, supporting **Sync now** and
personal automations. If the file is absent, the shortcut shows an alert (release 5; earlier releases opened Winner's Settings).
Release 1 configurations in iCloud are not migrated or deleted; reconnect once after
installing release 2. A missing default Shortcuts folder is different from a missing
file: `WFFileErrorIfNotFound=false` cannot suppress an unavailable folder/provider.
Use the explicit local root for both `WFFile` (read) and `WFFolder` (save).

The shortcut's only output is the fixed text `done`. Configuration and Health values
must never be output, because Apple appends output to the success callback URL.
Browser persistence contains only the setup step and connection ID.

## Data handling

The shortcut reads steps, flights climbed, and sleep; it never writes to Apple Health.
Optional distance, energy, heart-rate and weight uploads remain accepted by the server
for older/custom shortcuts, but this first bundled template does not request them.

An authenticated **GET** to `ingest-health` returns only yesterday/today's calendar-day
boundaries and a query start in the account's timezone. It does not return Health data
or update `last_used_at`. The shortcut uses these boundaries even if the phone is in a
different timezone. Day boundaries account for daylight saving changes.

For each day, the shortcut:

- Adds steps/flights separately per source and uses the highest single-source total.
  This avoids adding overlapping iPhone and Watch totals, but may differ from Health's
  merged source-priority total. Compare the first results with Health on the device.
- Merges overlapping asleep intervals of all sources (release 5; release 4 chose one
  source), splits sessions at gaps over three hours, and selects
  the longest session ending on that day. Awake and In Bed are not counted. Sessions
  over 16 hours are omitted. English and Italian asleep/stage labels are recognized;
  unknown labels are omitted and need a device-verified mapping for another locale.
- Omits missing values (empty strings are ignored by the existing receiver). No samples
  never become a fabricated zero. No available measurements means no POST or receipt.
- Sends daily totals, never increments, in separate POST requests for yesterday/today.
  The server stores steps/flights on the synced side (the higher of entered and synced counts), keeps a hand-entered sleep, and merges accepted fields atomically.

A successful install or callback is not evidence of Health permissions or a sync.
Failed requests stop with a short message. Existing revocation stops future uploads;
previously imported data remains. Permissions can be removed in Health/Shortcuts.

## Rebuilding and signing

```sh
python scripts/build-apple-shortcut.py
python scripts/test-apple-shortcut.py
```

The generator writes `assets/shortcuts/Winner for Life sync.unsigned.shortcut` with
stable UUIDs. Only the signed file in `public/shortcuts/` is served to users.
The current file was signed with Shortcuty's documented public signing API, in `anyone`
mode. Only the credential-free template is uploaded. The service is not involved in
installation, configuration, or Health sync after this one-time release step.

Sign a regenerated template with Apple's `shortcuts sign --mode anyone` on an iCloud
Mac, or POST the unsigned file to `https://sign.shortcuty.app/api/v1/sign`. Verify the
`AEA1` header and the source/signed SHA-256 receipt (`?response=json` returns `input_sha256` and
`signed_sha256`), then update `signed_sha256` and `signed_from_sha256` in the manifest.
Signing proves the file can be imported; it does not prove all actions execute correctly.

CI regenerates the source, exercises its control flow against synthetic Health samples,
and verifies both artifact hashes. This catches stale or missing signed releases.
Unit tests cover timezone/DST boundaries, URL encoding, retries and receipt semantics.
Browser checks cover actual signed-file download and account handoff, not HealthKit.

## Deployment and iPhone acceptance

Deploy the backward-compatible GET support before the new frontend:

```sh
npx supabase functions deploy ingest-health --project-ref polaqebdiwycachxrdpb --no-verify-jwt
```

No new database migration. The existing `20261207100000_apple_health.sql` is required.

On iPhone, verify: downloaded filename/imported name; configuration save without a
picker; partial Health permissions; first POST/receipt; callback to Safari/PWA; reopening
and running without input; source totals; overnight sleep; offline/locked-phone errors;
account reconnect; revocation. Do not mark `device_tested` true before these pass.

## Automatic sync on open

A web app cannot read HealthKit or start a Shortcut silently: any `shortcuts://` link
brings the Shortcuts app to the front, and an https `x-success` callback opens Safari,
not the Home Screen app. So the **iPhone** starts the sync and Winner only watches:

1. One-time, by hand (Settings → Apple Health → Automatic sync): Shortcuts → Automation →
   **App** → Winner → **Is Opened** → Run Shortcut **Winner for Life sync** → **Run
   Immediately**, Notify When Run off. Fallback: a **Time of Day** automation. Whether a
   Home Screen web app appears in the App list has not been checked on a device.
2. "I created it, test it" stores `wfl:health:auto:<user>` = `testing`.
3. Every time Winner comes to the front, `useAppleAutoSync` (src/native/appleHealth.ts)
   shows `AppleSyncBanner` and polls `api_tokens.last_used_at` every 2.5 s for up to 45 s.
   A receipt newer than the moment Winner opened ends it with a check mark and stores `on`.
   No receipt: a quiet "Couldn't reach Apple Health" pill with a Settings link, no toast.
4. The banner bar is indeterminate on purpose: the shortcut reports no progress, only the
   final receipt. A manual Sync now silences the watcher for two minutes.

Manual runs from the Home Screen app use no x-callback URLs (Shortcuts opens and stays
open; switch back to Winner). Safari tabs keep the callbacks.

The website cannot create personal automations or accept Apple's permissions for users.

## Schema and signing references

- [Apple: run with input](https://support.apple.com/en-bw/guide/shortcuts/apd624386f42/10.0/ios/27)
- [Apple: callbacks](https://support.apple.com/en-mk/guide/shortcuts/apdcd7f20a6f/ios)
- [Apple: signing](https://support.apple.com/en-hk/guide/shortcuts-mac/-apd455c82f02/mac)
- [Shortcuty signing API](https://github.com/Shortcuty/Signing-Server-API-Documentation)
- [Native Health action schemas](https://github.com/viticci/shortcuts-playground-plugin/blob/main/codex/skills/shortcuts-playground/HEALTHKIT.md)
- [iPhone-exported relative Health query example](https://zenn.dev/daimo0120/articles/01c7833a42e9c8?locale=en)
- [Filter schemas](https://github.com/viticci/shortcuts-playground-plugin/blob/main/codex/skills/shortcuts-playground/FILTERS.md)
- [Control-flow serialization](https://github.com/electrikmilk/cherri/blob/v2.4.0/shortcutgen.go)
- [Native local Files read/save references](https://gist.github.com/extratone/6fbdc1f9a7aec97bdbe9fbd3a90d6fd9/9ba7d932b57c551fea0cba2de133d898ac3819cd)
- [File action parameter catalogue](https://studio.shortcuty.app/docs/actions/)
- [Native parameter encodings](https://github.com/frontboat/shortcutkit/blob/main/docs/shortcut-file-format.md)
- [Dictionary If typing reproduced on Apple devices](https://github.com/lumpinif/Homebot/blob/main/docs/DESIGN.md#182-shortcut-flow)
