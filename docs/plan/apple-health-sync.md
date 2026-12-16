# Apple Health sync plan

Owner's plan (2026-12-16). Status: rules 1-2 implemented, window and automation notes below.

## What the owner wants

1. **Entered vs Apple Health: the higher number counts.** Enter 3,000 steps and Apple Health says
   10,000: it becomes 10,000. Apple Health says 10,000 and you entered 12,000: it stays 12,000.
2. **Show both numbers** in the app: what you entered and what Apple Health reported.
3. **Only new data on each sync.** Today the app takes today's data. Open it tomorrow and it takes
   tomorrow's. Skip a day and the next sync takes the two days it missed, never more than 7 days.
4. **Shortcuts should not open on every sync.**

## Done

- `daily_stats` keeps `steps_manual` / `steps_synced` (and the same for flights) plus
  `synced_source`. `steps` / `flights` stay the effective value (the higher one, a tie goes to the
  entry) so scoring, rankings and badges are unchanged. A trigger (`merge_daily_stats`) derives it,
  so every writer works: Apple Health RPC, the app, Health Connect, and older clients that still
  write `steps` + `steps_source`. Migration `20261216130000_stats_manual_and_synced.sql` also splits
  the rows that already exist. Local demo backend: `applyStatsInput` in `src/data/shared.ts`.
- The Today cards show both numbers ("You 3,000 · Apple Health 10,687 · higher counts") and the
  entry sheet shows the synced value next to the fields. The fields only hold what was entered.
- **Sleep is unchanged:** a sleep entered by hand is still never replaced by a synced one.
  Max does not fit a bedtime + wake-up pair; revisit if wanted.
- Garmin's edge function (`supabase/functions/garmin`) still skips days with a manual value until it
  is redeployed without that check. Its writes are routed correctly by the trigger either way.

## Sync window (not changed yet)

The shortcut sends **yesterday and today** (the server returns those two days) and reads the last
3 days from Health. That is smaller than the 7 days the owner mentioned; the server accepts up to
7 (`LIMITS.maxAgeDays`).

Idea for later, once the owner decides: `syncContext` returns the days between the token's
`last_used_at` and today (first run: today only; at most 7). The shortcut already loops over the
server's `days`, but its Health query has a fixed "last N days" row, and each extra day multiplies
the samples it loops over. Needs a new shortcut release (build, sign, reinstall) and a speed check
on a device before going to 7 days.

## Shortcuts opening on every sync

A web page cannot start a Shortcut silently. The only way to avoid the Shortcuts app opening is
the iPhone's own Personal Automation: Shortcuts > Automation > App > Winner > Is Opened > Run
Shortcut "Winner for Life sync" > Run Immediately, Notify When Run off. Settings > Apple Health >
Automatic sync walks through it. If Winner is missing from the app list, use a Time of Day
automation. Not verified on a device yet whether a Home Screen web app can be picked.

## Open checks on the phone

- Shortcut installs with Add Shortcut, without the file view trapping the app.
- Sync gives the higher value for today when a hand entry exists.
- The automation runs without opening Shortcuts.
