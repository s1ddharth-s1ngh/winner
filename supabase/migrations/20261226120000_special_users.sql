-- Special settings the owner gives to single users. Everyone in the group can read them (the app scores with
-- step_goal), but only an admin can change them: a user could otherwise lower their own goal for easy stars.
alter table public.profiles
  -- Steps for the full 4 stars; the lower tiers scale with it. Null = the app default (src/config/scoring.ts).
  add column step_goal integer check (step_goal between 1000 and 100000),
  -- Ask twice a day (morning, evening) about the Gurudwara visit and log a "yes" as a hobby.
  add column gurudwara_prompts boolean not null default false;

create function public.protect_special_settings()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
    and (new.step_goal, new.gurudwara_prompts) is distinct from (old.step_goal, old.gurudwara_prompts) then
    raise exception 'Special settings can only be changed by an admin.';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_special_settings
  before update on public.profiles
  for each row execute function public.protect_special_settings();

update public.profiles set step_goal = 10000, gurudwara_prompts = true
  where id = '1f64eb90-2086-4506-af13-83a0d6972a5e';
