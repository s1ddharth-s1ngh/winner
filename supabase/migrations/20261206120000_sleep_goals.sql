-- Goals belong to each profile and are visible under the existing profile RLS policies.
alter table public.profiles
  add column bedtime_goal text not null default '23:00'
    check (bedtime_goal ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column sleep_goal_minutes integer not null default 480
    check (sleep_goal_minutes between 1 and 960);
