-- Push notifications for chat messages, delivered even when the app is closed.
--   - Web Push (VAPID): the iPhone Home Screen app and any browser install (Android Chrome too).
--   - FCM: the Android app (a WebView cannot receive Web Push).
-- A new message calls the `chat-push` edge function through pg_net; the function sends the pushes.
-- Same alert rules as in the app: never my own messages; group chats only when I am mentioned.

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('web', 'fcm')),
  -- Web Push endpoint URL, or the FCM device token. One row per device (browser or app install).
  endpoint text not null unique check (char_length(endpoint) between 1 and 1000),
  p256dh text check (char_length(p256dh) <= 200),
  auth text check (char_length(auth) <= 100),
  created_at timestamptz not null default now(),
  constraint push_web_has_keys check ((kind = 'web') = (p256dh is not null and auth is not null))
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
create policy "push: read own devices" on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
-- Written only through the RPCs below (a device that changes account must move its row).

create function public.push_subscribe(p_kind text, p_endpoint text, p_p256dh text default null, p_auth text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null then
    raise exception 'Not signed in.';
  end if;
  -- The endpoint is a secret held by the device: whoever holds it owns the row.
  delete from public.push_subscriptions where endpoint = p_endpoint;
  insert into public.push_subscriptions (user_id, kind, endpoint, p256dh, auth)
  values (v_me, p_kind, p_endpoint, p_p256dh, p_auth);
end;
$$;

create function public.push_unsubscribe(p_endpoint text)
returns void
language sql security definer set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid());
$$;

revoke execute on function public.push_subscribe(text, text, text, text), public.push_unsubscribe(text) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text), public.push_unsubscribe(text) to authenticated;

-- Shared secret the trigger sends to the function (x-push-secret). Generated here, never copied by hand.
do $$
begin
  -- Dynamic SQL: a database without Vault (local tests) skips this instead of failing.
  if exists (select 1 from pg_namespace where nspname = 'vault') then
    execute $q$
      select vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'push_secret')
       where not exists (select 1 from vault.secrets where name = 'push_secret')
    $q$;
  end if;
end;
$$;

create function public.push_secret()
returns text
language plpgsql stable security definer set search_path = ''
as $$
begin
  return (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret');
end;
$$;
revoke execute on function public.push_secret() from public, anon, authenticated;
grant execute on function public.push_secret() to service_role;

-- Who gets a push for this message: active members with a device, minus the author;
-- in a group chat only the people mentioned.
create function public.push_recipients(p_message uuid)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select distinct m.user_id
    from public.chat_messages msg
    join public.chat_conversations c on c.id = msg.conversation_id
    join public.chat_members m on m.conversation_id = msg.conversation_id and m.deleted_at is null
    join public.push_subscriptions s on s.user_id = m.user_id
   where msg.id = p_message
     and msg.deleted_at is null
     and m.user_id is distinct from msg.author_id
     and (c.kind = 'direct' or m.user_id = any (msg.mentions));
$$;
revoke execute on function public.push_recipients(uuid) from public, anon, authenticated;
grant execute on function public.push_recipients(uuid) to service_role;

create function public._chat_push()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.push_recipients(new.id)) then
    perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/chat-push',
      headers := jsonb_build_object(
        'content-type', 'application/json',
        'x-push-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret')
      ),
      body := jsonb_build_object('message_id', new.id),
      timeout_milliseconds := 10000
    );
  end if;
  return new;
exception when others then
  -- A push problem must never stop a message from being sent.
  return new;
end;
$$;

create trigger chat_messages_push
  after insert on public.chat_messages
  for each row execute function public._chat_push();
