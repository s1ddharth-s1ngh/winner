-- Optional Apple Health measurements are private, even between group members.
create table public.health_daily (
  user_id uuid not null references public.profiles(id) on delete cascade,
  date date not null,
  distance_km numeric check (distance_km between 0 and 500),
  active_energy_kcal numeric check (active_energy_kcal between 0 and 20000),
  exercise_minutes numeric check (exercise_minutes between 0 and 1440),
  resting_heart_rate_bpm numeric check (resting_heart_rate_bpm between 20 and 250),
  weight_kg numeric check (weight_kg between 1 and 700),
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);
alter table public.health_daily enable row level security;
create policy "health: read own" on public.health_daily
  for select to authenticated using (user_id = (select auth.uid()));
create policy "health: delete own" on public.health_daily
  for delete to authenticated using (user_id = (select auth.uid()));
grant select, delete on public.health_daily to authenticated;
grant all on public.health_daily to service_role;
alter publication supabase_realtime add table public.health_daily;
alter publication supabase_realtime add table public.api_tokens;

-- One transaction: recheck the token under a lock, protect manual entries at
-- write time, merge only supplied fields, and acknowledge only committed writes.
create function public.ingest_apple_health(p_token_id uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  day date;
  current_row public.daily_stats%rowtype;
  value_row jsonb;
  saved jsonb := '{}'::jsonb;
  skipped jsonb := '[]'::jsonb;
begin
  select user_id into owner_id from public.api_tokens where id = p_token_id for update;
  if owner_id is null then raise exception 'Invalid or revoked token'; end if;

  for day in
    select distinct (v->>'date')::date
    from jsonb_each(p_data) as e(k,v)
    where k in ('steps', 'flights', 'sleep')
    order by 1
  loop
    insert into public.daily_stats(user_id, date) values (owner_id, day)
      on conflict (user_id, date) do nothing;
    select * into current_row from public.daily_stats where user_id = owner_id and date = day for update;

    value_row := p_data->'steps';
    if (value_row->>'date')::date = day then
      if current_row.steps_source = 'manual' then
        skipped := skipped || jsonb_build_array('steps (entered by hand)');
      else
        update public.daily_stats set steps = (value_row->>'steps')::integer, steps_source = 'ios_shortcut'
          where user_id = owner_id and date = day;
        saved := saved || jsonb_build_object('steps', value_row);
      end if;
    end if;
    value_row := p_data->'flights';
    if (value_row->>'date')::date = day then
      if current_row.flights_source = 'manual' then
        skipped := skipped || jsonb_build_array('flights (entered by hand)');
      else
        update public.daily_stats set flights = (value_row->>'flights')::integer, flights_source = 'ios_shortcut'
          where user_id = owner_id and date = day;
        saved := saved || jsonb_build_object('flights', value_row);
      end if;
    end if;
    value_row := p_data->'sleep';
    if (value_row->>'date')::date = day then
      if current_row.sleep_source = 'manual' then
        skipped := skipped || jsonb_build_array('sleep (entered by hand)');
      else
        update public.daily_stats set sleep_start = (value_row->>'start')::timestamptz,
          sleep_end = (value_row->>'end')::timestamptz, sleep_minutes = (value_row->>'minutes')::integer,
          sleep_source = 'ios_shortcut' where user_id = owner_id and date = day;
        saved := saved || jsonb_build_object('sleep', value_row);
      end if;
    end if;
  end loop;

  if p_data ? 'metrics' then
    day := (p_data->'metrics'->>'date')::date;
    value_row := p_data->'metrics'->'values';
    insert into public.health_daily as h (user_id, date, distance_km, active_energy_kcal,
      exercise_minutes, resting_heart_rate_bpm, weight_kg)
    values (owner_id, day, (value_row->>'distance_km')::numeric, (value_row->>'active_energy_kcal')::numeric,
      (value_row->>'exercise_minutes')::numeric, (value_row->>'resting_heart_rate_bpm')::numeric,
      (value_row->>'weight_kg')::numeric)
    on conflict (user_id, date) do update set
      distance_km = coalesce(excluded.distance_km, h.distance_km),
      active_energy_kcal = coalesce(excluded.active_energy_kcal, h.active_energy_kcal),
      exercise_minutes = coalesce(excluded.exercise_minutes, h.exercise_minutes),
      resting_heart_rate_bpm = coalesce(excluded.resting_heart_rate_bpm, h.resting_heart_rate_bpm),
      weight_kg = coalesce(excluded.weight_kg, h.weight_kg), updated_at = now();
    saved := saved || jsonb_build_object('metrics', p_data->'metrics');
  end if;
  update public.api_tokens set last_used_at = now() where id = p_token_id;
  return jsonb_build_object('ok', true, 'saved', saved, 'skipped', skipped);
end;
$$;
revoke all on function public.ingest_apple_health(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_apple_health(uuid, jsonb) to service_role;
