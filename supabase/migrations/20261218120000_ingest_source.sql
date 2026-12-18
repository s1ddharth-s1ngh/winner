-- Same endpoint for the Android app's background upload: p_data.source = 'health_connect' labels the rows
-- 'Android' and only ever raises a synced value, so a phone that only knows its own counter never lowers
-- what Health Connect or Garmin already wrote. Without `source` nothing changes for the iPhone Shortcut.
create or replace function public.ingest_apple_health(p_token_id uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  day date;
  current_row public.daily_stats%rowtype;
  value_row jsonb;
  saved jsonb := '{}'::jsonb;
  skipped jsonb := '[]'::jsonb;
  v_source public.data_source := case when p_data->>'source' = 'health_connect' then 'health_connect'::public.data_source else 'ios_shortcut'::public.data_source end;
  v_raise_only boolean := coalesce(p_data->>'source' = 'health_connect', false);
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
      if not v_raise_only or coalesce(current_row.steps_synced, -1) < (value_row->>'steps')::integer then
        update public.daily_stats set steps_synced = (value_row->>'steps')::integer, synced_source = v_source
          where user_id = owner_id and date = day;
      end if;
      saved := saved || jsonb_build_object('steps', value_row);
    end if;
    value_row := p_data->'flights';
    if (value_row->>'date')::date = day then
      if not v_raise_only or coalesce(current_row.flights_synced, -1) < (value_row->>'flights')::integer then
        update public.daily_stats set flights_synced = (value_row->>'flights')::integer, synced_source = v_source
          where user_id = owner_id and date = day;
      end if;
      saved := saved || jsonb_build_object('flights', value_row);
    end if;
    value_row := p_data->'sleep';
    if (value_row->>'date')::date = day then
      if current_row.sleep_source = 'manual' then
        skipped := skipped || jsonb_build_array('sleep (entered by hand)');
      else
        update public.daily_stats set sleep_start = (value_row->>'start')::timestamptz,
          sleep_end = (value_row->>'end')::timestamptz, sleep_minutes = (value_row->>'minutes')::integer,
          sleep_source = v_source where user_id = owner_id and date = day;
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
