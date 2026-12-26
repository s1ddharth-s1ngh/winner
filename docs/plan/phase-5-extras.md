# Phase 5 — Extras

- [x] Workouts / hobbies log: type, duration, note; list + delete; +1★ per full hour of hobbies per day (all sessions of the day add up, rounded down)
- [x] Migration: `workouts` + RLS
- [x] Stats screen:
  - month calendar with steps per day colored by stars (StepUp style)
  - weekly steps bar chart with goal line
  - sleep schedule chart: bedtime → wake bars per night, target bedtime line
  - averages, best day, best month, longest streaks, total hobby time
- [x] Polish: empty states, loading skeletons, toasts, transitions, accessible focus states
- [x] Dark theme + full visual redesign (2026-11-14). Checked on the Android 17 emulator: the theme follows the system live and the status bar icons switch (light on dark, dark on light).
- [x] Special users (2026-12-26, migration `20261226120000_special_users.sql`): `profiles.step_goal` (steps for 4★, lower tiers
      scale with it) and `profiles.gurudwara_prompts` (morning and evening question in the app, a yes is logged as a hobby of
      `GURUDWARA.minutes`). Only an admin can change them, in the Supabase SQL editor.
