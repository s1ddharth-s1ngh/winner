-- Study sessions share the existing ownership, group visibility and realtime rules.
-- Allow a full day's study in one entry; hobby session limits stay at 600 minutes.
alter table public.workouts drop constraint workouts_duration_min_check;
alter table public.workouts add constraint workouts_duration_min_check
  check (duration_min between 1 and case when type = 'Study' then 1440 else 600 end);
