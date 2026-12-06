-- Naps are separate from synced overnight sleep, so sync cannot overwrite them.
alter table public.daily_stats add column nap_minutes integer not null default 0
  check (nap_minutes between 0 and 960);
