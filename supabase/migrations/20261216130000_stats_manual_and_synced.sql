-- Steps and stairs keep two raw values per day: what the user entered (`*_manual`) and what an
-- automatic source reported (`*_synced`: Apple Health, Health Connect, Garmin). `steps` / `flights`
-- stay the effective number that scoring and rankings read: the higher of the two.
-- Sleep is unchanged: a manual sleep entry is still never overwritten.
alter table public.daily_stats
  add column steps_manual integer check (steps_manual between 0 and 100000),
  add column steps_synced integer check (steps_synced between 0 and 100000),
  add column flights_manual integer check (flights_manual between 0 and 500),
  add column flights_synced integer check (flights_synced between 0 and 500),
  add column synced_source public.data_source check (synced_source <> 'manual');

-- Split what is stored today. updated_at keeps meaning "last real change".
alter table public.daily_stats disable trigger daily_stats_touch_updated_at;
update public.daily_stats set
  steps_manual = case when steps_source = 'manual' then steps end,
  steps_synced = case when steps_source <> 'manual' then steps end,
  flights_manual = case when flights_source = 'manual' then flights end,
  flights_synced = case when flights_source <> 'manual' then flights end,
  synced_source = coalesce(
    case when steps_source <> 'manual' then steps_source end,
    case when flights_source <> 'manual' then flights_source end);
alter table public.daily_stats enable trigger daily_stats_touch_updated_at;

-- Derives the effective value from the two raw ones. A writer that only knows
-- steps / steps_source (an older app, Health Connect, Garmin) is routed to its side first.
create function public.merge_daily_stats()
returns trigger language plpgsql set search_path = '' as $$
declare
  raw_changed boolean;
  legacy_write boolean;
begin
  raw_changed := case when tg_op = 'INSERT' then new.steps_manual is not null or new.steps_synced is not null
    else new.steps_manual is distinct from old.steps_manual or new.steps_synced is distinct from old.steps_synced end;
  legacy_write := not raw_changed and case when tg_op = 'INSERT' then new.steps is not null
    else new.steps is distinct from old.steps or new.steps_source is distinct from old.steps_source end;
  if legacy_write then
    if new.steps is null then
      -- A legacy clear empties the side that held the effective value.
      if tg_op = 'UPDATE' then
        if old.steps_source = 'manual' then new.steps_manual := null; else new.steps_synced := null; end if;
      end if;
    elsif new.steps_source = 'manual' then
      new.steps_manual := new.steps;
    else
      new.steps_synced := new.steps;
      new.synced_source := new.steps_source;
    end if;
  end if;
  new.steps := greatest(new.steps_manual, new.steps_synced);
  new.steps_source := case
    when new.steps is null then null
    when new.steps_manual is not null and new.steps_manual >= coalesce(new.steps_synced, 0) then 'manual'::public.data_source
    else coalesce(new.synced_source, 'ios_shortcut'::public.data_source) end;

  raw_changed := case when tg_op = 'INSERT' then new.flights_manual is not null or new.flights_synced is not null
    else new.flights_manual is distinct from old.flights_manual or new.flights_synced is distinct from old.flights_synced end;
  legacy_write := not raw_changed and case when tg_op = 'INSERT' then new.flights is not null
    else new.flights is distinct from old.flights or new.flights_source is distinct from old.flights_source end;
  if legacy_write then
    if new.flights is null then
      if tg_op = 'UPDATE' then
        if old.flights_source = 'manual' then new.flights_manual := null; else new.flights_synced := null; end if;
      end if;
    elsif new.flights_source = 'manual' then
      new.flights_manual := new.flights;
    else
      new.flights_synced := new.flights;
      new.synced_source := new.flights_source;
    end if;
  end if;
  new.flights := greatest(new.flights_manual, new.flights_synced);
  new.flights_source := case
    when new.flights is null then null
    when new.flights_manual is not null and new.flights_manual >= coalesce(new.flights_synced, 0) then 'manual'::public.data_source
    else coalesce(new.synced_source, 'ios_shortcut'::public.data_source) end;
  return new;
end;
$$;

create trigger daily_stats_merge
  before insert or update on public.daily_stats
  for each row execute function public.merge_daily_stats();

-- Apple Health: steps and flights are stored on the synced side, the trigger keeps the higher value.
-- A hand-entered sleep is still skipped.
create or replace function public.ingest_apple_health(p_token_id uuid, p_data jsonb)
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
      update public.daily_stats set steps_synced = (value_row->>'steps')::integer, synced_source = 'ios_shortcut'
        where user_id = owner_id and date = day;
      saved := saved || jsonb_build_object('steps', value_row);
    end if;
    value_row := p_data->'flights';
    if (value_row->>'date')::date = day then
      update public.daily_stats set flights_synced = (value_row->>'flights')::integer, synced_source = 'ios_shortcut'
        where user_id = owner_id and date = day;
      saved := saved || jsonb_build_object('flights', value_row);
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
