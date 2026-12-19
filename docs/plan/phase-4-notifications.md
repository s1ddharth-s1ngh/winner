# Phase 4 — "X passed you" notifications

Simplest approach that works for everyone:

- **In-app inbox** (bell icon): when the leaderboard is refreshed, compare the current ranking with
  the last one seen; if someone moved above you, record "X passed you" (steps today + overall).
  Max N per day (`NOTIFICATIONS.maxPerDay` in `src/config/scoring.ts`).
- **Phone notifications while the app is open/backgrounded:** done via the service worker
  (`showNotification`), opt-in from Settings.
- **Push when the app is closed (needs Supabase):** Web Push (VAPID) for the PWA. On iPhone it works only
  when the PWA is on the Home Screen (iOS 16.4+). Web Push does NOT work inside the Android app's WebView,
  so Android users either also install the PWA for push, or we add FCM later.

Tasks:
- [x] `src/domain/overtakes.ts` + tests: diff two rankings → overtake events, daily cap
- [x] Inbox screen + unread badge on the bell
- [x] Settings toggles (steps / overall / phone notifications)
- [x] Push backend for chat messages (`docs/guides/notifications.md`). Overtakes still notify only while the app runs.
- [ ] Push for overtakes, same pipeline. Design (documented here, implemented once Supabase exists):
  - table `push_subscriptions(user_id, endpoint, p256dh, auth)`
  - DB trigger on `daily_stats` → edge function `notify-overtakes` → `web-push` with VAPID keys
    stored as Supabase secrets

## Study sessions

- Timer (1–240 minutes) and stopwatch (up to 24 hours), with pause/resume and a growing star.
- Active sessions are stored per account on the device. Time is derived from timestamps, so suspended
  pages recover accurately; paused time does not count. Completed sessions wait for an explicit save.
- Saving uses a stable workout UUID and ignores duplicate inserts, so retries after a network error
  cannot award the same session twice. Only whole minutes are saved, to the session's starting date
  in the profile timezone. Existing daily study scoring stays unchanged.
- iPhone remains a Home Screen PWA: no native iOS project, App Store distribution or Live Activity.
  Web notifications are opt-in and show a study message; completion is delivered when the page is
  active or resumes. They cannot provide an OS chronometer or a reliable closed-app timer alarm.
  A notification tap opens the saved session using the current service-worker scope (including `/winner/`).
- Android uses Local Notifications for the explicit permission request and scheduled completion,
  plus `StudyNotificationPlugin` for an OS-rendered chronometer in the notification shade. The
  chronometer does not rely on WebView ticks. Pause cancels the pending completion alert, resume
  reschedules it, and finish/discard removes the ongoing clock. No exact-alarm permission is requested;
  Android may delay the completion alert while saving battery. The clock expires at its deadline.
- No app blocking is included. Neither mode requires notification permission to work.

Validation: clock/notification unit tests; retry behavior with Postgres RLS; browser checks for
pause, reload, timer completion, stopwatch, failed saves and narrow screens. Android APK compiles;
notification delivery and iPhone Home Screen behavior still require real-device acceptance checks.
