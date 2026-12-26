import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Applies every migration to an in-memory Postgres (PGlite) with Supabase stand-ins, then checks RLS.
const dir = fileURLToPath(new URL('../migrations/', import.meta.url))
const db = new PGlite()
const q = (sql, p) => db.query(sql, p)
let fails = 0
const check = (name, cond) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}`); if (!cond) fails++ }

// Minimal stand-ins for what Supabase provides.
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon;
  grant execute on function auth.uid() to authenticated, anon;
  create publication supabase_realtime;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;
`)
for (const f of readdirSync(dir).sort()) {
  // PGlite has no background scheduler; this migration only schedules cron log cleanup.
  if (f === '20261119011904_cron_cleanup.sql') {
    console.log('skipped scheduler-only migration (pg_cron unavailable in PGlite)', f)
    continue
  }
  await db.exec(readFileSync(join(dir, f), 'utf8'))
  console.log('applied', f)
}
await db.exec(`grant usage on schema public to authenticated, anon;
  grant select, insert, update, delete on all tables in schema public to authenticated;`)

const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b', C = '00000000-0000-0000-0000-00000000000c'
await q(`insert into auth.users (id, email, raw_user_meta_data) values ($1,'alice@x.io','{"timezone":"Europe/London"}'),($2,'bob@x.io','{}'),($3,'carol@x.io','{}')`, [A, B, C])
const p = await q(`select username, timezone from public.profiles where id=$1`, [A])
check('profile trigger', p.rows[0].username === 'alice' && p.rows[0].timezone === 'Europe/London')

const as = async (uid, fn) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`)
  try { return await fn() } finally { await db.exec(`reset role;`) }
}

const g = await as(A, () => q(`select * from public.create_group('Early Birds')`))
const defaultGoals = await as(A, () => q(`select bedtime_goal, sleep_goal_minutes from public.profiles where id=$1`, [A]))
check('sleep goals have defaults', defaultGoals.rows[0].bedtime_goal === '23:00' && defaultGoals.rows[0].sleep_goal_minutes === 480)
await as(A, () => q(`update public.profiles set bedtime_goal='01:30', sleep_goal_minutes=450 where id=$1`, [A]))
const savedGoals = await as(A, () => q(`select bedtime_goal, sleep_goal_minutes from public.profiles where id=$1`, [A]))
check('personal sleep goals persist', savedGoals.rows[0].bedtime_goal === '01:30' && savedGoals.rows[0].sleep_goal_minutes === 450)
for (const [column, value] of [['bedtime_goal', '24:00'], ['sleep_goal_minutes', 0], ['sleep_goal_minutes', 961]]) {
  let rejected = false
  try { await as(A, () => q(`update public.profiles set ${column}=$1 where id=$2`, [value, A])) } catch { rejected = true }
  check(`invalid sleep goal rejected: ${column}=${value}`, rejected)
}
await as(B, () => q(`update public.profiles set sleep_goal_minutes=600 where id=$1`, [A]))
check('cannot change another user sleep goals', (await q(`select sleep_goal_minutes from public.profiles where id=$1`, [A])).rows[0].sleep_goal_minutes === 450)

// Special settings (step goal, Gurudwara prompts): an admin sets them, group mates read them, users cannot change them.
const special = async () => (await q(`select step_goal, gurudwara_prompts from public.profiles where id=$1`, [A])).rows[0]
check('special settings are off by default', (await special()).step_goal === null && (await special()).gurudwara_prompts === false)
await q(`update public.profiles set step_goal=10000, gurudwara_prompts=true where id=$1`, [A])
check('admin sets special settings', (await special()).step_goal === 10000 && (await special()).gurudwara_prompts === true)
for (const change of ['step_goal=1000', 'step_goal=null', 'gurudwara_prompts=false']) {
  let rejected = false
  try { await as(A, () => q(`update public.profiles set ${change} where id=$1`, [A])) } catch { rejected = true }
  check(`user cannot change own special setting: ${change}`, rejected)
}
await as(A, () => q(`update public.profiles set username='alice2' where id=$1`, [A]))
check('special user can still edit the profile', (await q(`select username from public.profiles where id=$1`, [A])).rows[0].username === 'alice2')
await q(`update public.profiles set username='alice' where id=$1`, [A])

const code = g.rows[0].invite_code
check('create_group returns code', /^[A-Z0-9]{6}$/.test(code))
await as(B, () => q(`select * from public.join_group($1)`, [code.toLowerCase()]))
await as(B, () => q(`select * from public.join_group($1)`, [code])) // idempotent
let err = null
try { await as(C, () => q(`select * from public.join_group('ZZZZZZ')`)) } catch (e) { err = e.message }
check('join_group bad code errors', err?.includes('No group found'))

await as(A, () => q(`insert into public.daily_stats (date, steps, steps_source) values ('2026-11-14', 9000, 'manual')`))
await as(A, () => q(`insert into public.daily_stats (date, sleep_start, sleep_end, sleep_minutes, sleep_source) values ('2026-11-14', '2026-11-13T22:30Z', '2026-11-14T06:30Z', 480, 'manual')
  on conflict (user_id, date) do update set sleep_start = excluded.sleep_start, sleep_end = excluded.sleep_end, sleep_minutes = excluded.sleep_minutes, sleep_source = excluded.sleep_source`))
const merged = await as(A, () => q(`select steps, sleep_minutes from public.daily_stats where user_id=$1`, [A]))
check('partial upsert keeps steps', merged.rows[0].steps === 9000 && merged.rows[0].sleep_minutes === 480)

check('B sees A stats (same group)', (await as(B, () => q(`select * from public.daily_stats`))).rows.length === 1)
check('C sees no stats', (await as(C, () => q(`select * from public.daily_stats`))).rows.length === 0)
check('C sees only own profile', (await as(C, () => q(`select * from public.profiles`))).rows.length === 1)
check('B sees 2 profiles', (await as(B, () => q(`select * from public.profiles`))).rows.length === 2)
check('C sees no groups', (await as(C, () => q(`select * from public.groups`))).rows.length === 0)
check('B sees 2 members', (await as(B, () => q(`select * from public.group_members`))).rows.length === 2)

err = null
try { await as(B, () => q(`insert into public.daily_stats (user_id, date, steps) values ($1, '2026-11-15', 1)`, [A])) } catch (e) { err = e.message }
check('B cannot write A stats', !!err)
const upd = await as(B, () => q(`update public.daily_stats set steps = 1 where user_id=$1`, [A]))
check('B cannot update A stats', upd.affectedRows === 0)
err = null
try { await as(A, () => q(`insert into public.daily_stats (date, steps) values ('2026-11-16', 200000)`)) } catch (e) { err = e.message }
check('absurd steps rejected', !!err)
err = null
try { await as(A, () => q(`insert into public.groups (name, invite_code, created_by) values ('x','ABCDEF',$1)`, [A])) } catch (e) { err = e.message }
check('direct group insert blocked', !!err)

await as(A, () => q(`insert into public.workouts (date, type, duration_min) values ('2026-11-14','Gym',45)`))
check('B sees A workout', (await as(B, () => q(`select * from public.workouts`))).rows.length === 1)
check('C sees no workout', (await as(C, () => q(`select * from public.workouts`))).rows.length === 0)

const study = (await as(A, () => q(`insert into public.workouts (date, type, duration_min) values ('2026-12-06','Study',720) returning id`))).rows[0].id
check('12-hour study session persists', (await as(A, () => q(`select duration_min from public.workouts where id=$1`, [study]))).rows[0].duration_min === 720)
check('B sees A study session', (await as(B, () => q(`select * from public.workouts where id=$1`, [study]))).rows.length === 1)
check('C cannot read study session', (await as(C, () => q(`select * from public.workouts where id=$1`, [study]))).rows.length === 0)
check('B cannot delete A study session', (await as(B, () => q(`delete from public.workouts where id=$1`, [study]))).affectedRows === 0)
for (const [type, minutes] of [['Study', 0], ['Study', 1441], ['Gym', 720]]) {
  err = null
  try { await as(A, () => q(`insert into public.workouts (date, type, duration_min) values ('2026-12-06',$1,$2)`, [type, minutes])) } catch (e) { err = e.message }
  check(`${type} rejects ${minutes} minutes`, !!err)
}
check('A can delete own study session', (await as(A, () => q(`delete from public.workouts where id=$1`, [study]))).affectedRows === 1)

// A recovered timer retries its client-generated UUID without awarding minutes twice.
const focusId = '00000000-0000-0000-0000-000000000f01'
const saveFocus = () => as(A, () => q(`insert into public.workouts (id, date, type, duration_min)
  values ($1, '2026-11-14', 'Study', 25) on conflict (id) do nothing`, [focusId]))
await saveFocus()
await saveFocus()
check('Focus retry saves one session with the original duration',
  (await as(A, () => q(`select duration_min from public.workouts where id=$1`, [focusId]))).rows[0].duration_min === 25)
check('Focus retry does not double-count minutes',
  Number((await as(A, () => q(`select sum(duration_min) as minutes from public.workouts where id=$1`, [focusId]))).rows[0].minutes) === 25)
await as(A, () => q(`delete from public.workouts where id=$1`, [focusId]))

await as(A, () => q(`insert into public.api_tokens (label, token_hash) values ('iPhone', repeat('a', 64))`))
check('B cannot read A tokens', (await as(B, () => q(`select * from public.api_tokens`))).rows.length === 0)
check('A reads own token', (await as(A, () => q(`select * from public.api_tokens`))).rows.length === 1)

await q(`insert into public.garmin_links (user_id, key_hint) values ($1, 'abcd')`, [A])
await q(`insert into public.garmin_secrets (user_id, key_ciphertext) values ($1, 'iv.ct')`, [A])
check('A reads own Garmin link', (await as(A, () => q(`select * from public.garmin_links`))).rows.length === 1)
check('B cannot read A Garmin link', (await as(B, () => q(`select * from public.garmin_links`))).rows.length === 0)
check('A cannot read own Garmin secret', (await as(A, () => q(`select * from public.garmin_secrets`))).rows.length === 0)
err = null
try { await as(A, () => q(`insert into public.garmin_links (user_id, key_hint) values ($1, 'x')`, [B])) } catch (e) { err = e.message }
check('clients cannot write Garmin links', !!err)
check('A cannot change own Garmin link', (await as(A, () => q(`update public.garmin_links set last_error = null`))).affectedRows === 0)
await as(A, () => q(`insert into public.workouts (date, type, duration_min, external_id) values ('2026-11-14','Run',30,'garmin:1')`))
err = null
try { await as(A, () => q(`insert into public.workouts (date, type, duration_min, external_id) values ('2026-11-14','Run',30,'garmin:1')`)) } catch (e) { err = e.message }
check('Garmin activity stored once', !!err)

// Apple Health: transactional ingestion, per-field manual protection and private extras.
const healthToken = (await q(`select id from public.api_tokens where user_id=$1`, [A])).rows[0].id
const ingestHealth = (payload, tokenId = healthToken) => q(`select public.ingest_apple_health($1, $2::jsonb) as result`, [tokenId, JSON.stringify(payload)])
const healthPayload = {
  ok: true,
  steps: { date: '2026-11-14', steps: 12000 },
  flights: { date: '2026-11-14', flights: 12 },
  sleep: { date: '2026-11-14', start: '2026-11-13T22:00:00Z', end: '2026-11-14T06:00:00Z', minutes: 460 },
  metrics: { date: '2026-11-14', values: { distance_km: 6.5, weight_kg: 72 } },
}
const healthResult = (await ingestHealth(healthPayload)).rows[0].result
check('Health skips only the hand-entered sleep', healthResult.skipped.length === 1 && healthResult.saved.steps.steps === 12000 && healthResult.saved.flights.flights === 12)
const dayStats = async () => (await q(`select steps, steps_source, steps_manual, steps_synced, synced_source, flights, flights_source from public.daily_stats where user_id=$1 and date='2026-11-14'`, [A])).rows[0]
let day = await dayStats()
check('Health higher than manual steps counts and both stay stored', day.steps === 12000 && day.steps_source === 'ios_shortcut' && day.steps_manual === 9000 && day.steps_synced === 12000)
check('Health flights with no manual entry count', day.flights === 12 && day.flights_source === 'ios_shortcut')
await ingestHealth({ steps: { date: '2026-11-14', steps: 5000 } })
day = await dayStats()
check('Manual steps higher than Health keep counting', day.steps === 9000 && day.steps_source === 'manual' && day.steps_synced === 5000)
await as(A, () => q(`update public.daily_stats set steps_manual = 3000 where user_id=$1 and date='2026-11-14'`, [A]))
day = await dayStats()
check('Lowering the manual entry below Health lets Health count', day.steps === 5000 && day.steps_source === 'ios_shortcut' && day.steps_manual === 3000)
await as(A, () => q(`update public.daily_stats set steps_manual = null where user_id=$1 and date='2026-11-14'`, [A]))
day = await dayStats()
check('Clearing the manual entry leaves the synced value', day.steps === 5000 && day.steps_manual === null)
await as(A, () => q(`update public.daily_stats set steps = 4000, steps_source = 'manual' where user_id=$1 and date='2026-11-14'`, [A]))
day = await dayStats()
check('An older app writing steps + source is routed to the manual side', day.steps_manual === 4000 && day.steps === 5000)
await as(A, () => q(`update public.daily_stats set steps_manual = 9000 where user_id=$1 and date='2026-11-14'`, [A]))
await ingestHealth(healthPayload)
check('Health repeated upload is idempotent', (await q(`select * from public.health_daily where user_id=$1`, [A])).rows.length === 1)
// Android background upload: labelled 'health_connect', never lowers what is already synced.
const android = (date, steps) => ingestHealth({ source: 'health_connect', steps: { date, steps } })
const dayOf = async (date) => (await q(`select steps, steps_synced, synced_source from public.daily_stats where user_id=$1 and date=$2`, [A, date])).rows[0]
await android('2026-11-14', 7000)
day = await dayStats()
check('Android upload lower than the synced value changes nothing', day.steps_synced === 12000 && day.synced_source === 'ios_shortcut')
await android('2026-11-14', 13000)
day = await dayStats()
check('Android upload higher than the synced value raises it and labels it Android', day.steps_synced === 13000 && day.synced_source === 'health_connect' && day.steps === 13000)
await android('2026-11-16', 4000)
await android('2026-11-16', 3000)
check('Android upload creates a day and keeps the higher count', (await dayOf('2026-11-16')).steps === 4000 && (await dayOf('2026-11-16')).synced_source === 'health_connect')
await ingestHealth({ steps: { date: '2026-11-16', steps: 1000 } })
check('Without a source the iPhone upload still overwrites', (await dayOf('2026-11-16')).steps_synced === 1000 && (await dayOf('2026-11-16')).synced_source === 'ios_shortcut')
await as(A, () => q(`delete from public.daily_stats where user_id=$1 and date='2026-11-16'`, [A]))
await ingestHealth({ metrics: { date: '2026-11-14', values: { active_energy_kcal: 0 } } })
const healthMerged = (await as(A, () => q(`select * from public.health_daily`))).rows[0]
check('Health partial merge preserves absent metrics and explicit zero', Number(healthMerged.weight_kg) === 72 && Number(healthMerged.active_energy_kcal) === 0)
check('Health private metrics hidden from group mates', (await as(B, () => q(`select * from public.health_daily`))).rows.length === 0)
check('Health private metrics hidden from strangers', (await as(C, () => q(`select * from public.health_daily`))).rows.length === 0)
let healthDenied = false
try { await as(A, () => ingestHealth(healthPayload)) } catch { healthDenied = true }
check('Health ingestion cannot be called by a signed-in client', healthDenied)
healthDenied = false
try { await as(A, () => q(`insert into public.health_daily (user_id, date, weight_kg) values ($1, '2026-11-15', 80)`, [A])) } catch { healthDenied = true }
check('Health client cannot forge imported measurements', healthDenied)
const receiptBefore = (await q(`select last_used_at from public.api_tokens where id=$1`, [healthToken])).rows[0].last_used_at
healthDenied = false
try { await ingestHealth({ flights: { date: '2026-11-14', flights: 99 }, metrics: { date: '2026-11-14', values: { weight_kg: -1 } } }) } catch { healthDenied = true }
check('Health failed transaction rolls back all fields', healthDenied && (await q(`select flights from public.daily_stats where user_id=$1 and date='2026-11-14'`, [A])).rows[0].flights === 12)
check('Health failed transaction does not acknowledge receipt', new Date((await q(`select last_used_at from public.api_tokens where id=$1`, [healthToken])).rows[0].last_used_at).getTime() === new Date(receiptBefore).getTime())
check('Health group mate cannot delete measurements', (await as(B, () => q(`delete from public.health_daily where user_id=$1`, [A]))).affectedRows === 0)
check('Health owner can delete measurements', (await as(A, () => q(`delete from public.health_daily where user_id=$1`, [A]))).affectedRows === 1)
const revokedToken = (await q(`insert into public.api_tokens (user_id, label, token_hash) values ($1, 'revoked', repeat('b',64)) returning id`, [A])).rows[0].id
await as(A, () => q(`delete from public.api_tokens where id=$1`, [revokedToken]))
healthDenied = false
try { await ingestHealth(healthPayload, revokedToken) } catch { healthDenied = true }
check('Health revoked token cannot ingest or recreate data', healthDenied)

// --- Chat ---------------------------------------------------------------------------------------
const chats = async (uid) => (await as(uid, () => q(`select public.chat_list() as l`))).rows[0].l
const uuids = (ids) => `{${ids.join(',')}}`
const send = async (uid, conv, body, mentions = [], reply = null) =>
  (await as(uid, () => q(`select public.chat_send($1, $2, $3::uuid[], $4) as id`, [conv, body, uuids(mentions), reply]))).rows[0].id
const fails_ = async (fn) => { try { await fn(); return null } catch (e) { return e.message } }
const msg = async (id) => (await q(`select * from public.chat_messages where id = $1`, [id])).rows[0]

check('chat: no group, no chats', (await chats(C)).length === 0)
const listA = await chats(A)
const groupChat = listA[0]?.id
check('chat: group chat created with both members', listA.length === 1 && listA[0].kind === 'group' && listA[0].members.length === 2)

const m1 = await send(A, groupChat, `Hi @[bob](u:${B})`, [B, C, A])
check('chat: mentions keep only other members', JSON.stringify((await msg(m1)).mentions) === JSON.stringify([B]))
const listB = await chats(B)
check('chat: B has 1 unread with 1 mention', listB[0].unread === 1 && listB[0].unread_mentions === 1)
check('chat: own message is not unread', (await chats(A))[0].unread === 0)
check('chat: C cannot read group messages', (await as(C, () => q(`select * from public.chat_messages`))).rows.length === 0)
check('chat: C cannot write into group chat', (await fails_(() => send(C, groupChat, 'hi')))?.includes('Chat not found'))
check('chat: empty message rejected', (await fails_(() => send(A, groupChat, '   ')))?.includes('empty'))

await as(C, () => q(`select * from public.create_group('Night Owls')`))
check('chat: another group chat stays hidden', (await chats(A)).length === 1 && (await chats(C)).length === 1)

const dm = (await as(A, () => q(`select public.chat_open_direct($1) as id`, [B]))).rows[0].id
const dm2 = (await as(B, () => q(`select public.chat_open_direct($1) as id`, [A]))).rows[0].id
check('chat: one direct chat per pair, either order', dm && dm === dm2)
check('chat: no direct with a non group mate', (await fails_(() => as(A, () => q(`select public.chat_open_direct($1)`, [C]))))?.includes('friends from your groups'))
const d1 = await send(A, dm, 'psst', [C])
check('chat: direct mention of non member dropped', (await msg(d1)).mentions.length === 0)
check('chat: C cannot read the direct', (await as(C, () => q(`select * from public.chat_messages where conversation_id = $1`, [dm]))).rows.length === 0)

check('chat: B cannot edit A message', (await fails_(() => as(B, () => q(`select public.chat_edit($1, 'x')`, [m1]))))?.includes('own messages'))
await as(A, () => q(`select public.chat_edit($1, 'Hi all')`, [m1]))
check('chat: A edits own message', (await msg(m1)).body === 'Hi all' && (await msg(m1)).edited_at !== null)
check('chat: B cannot delete A message', (await fails_(() => as(B, () => q(`select public.chat_delete($1)`, [m1]))))?.includes('own messages'))
check('chat: B cannot delete A direct message', (await fails_(() => as(B, () => q(`select public.chat_delete($1)`, [d1]))))?.includes('own messages'))
const mB = await send(B, groupChat, 'oops')
await as(A, () => q(`select public.chat_delete($1)`, [mB]))
check('chat: group owner deletes B message, emptied', (await msg(mB)).body === '' && (await msg(mB)).deleted_at !== null)

await as(B, () => q(`select public.chat_react($1, '👍')`, [m1]))
check('chat: reaction added', JSON.stringify((await msg(m1)).reactions) === JSON.stringify({ '👍': [B] }))
await as(B, () => q(`select public.chat_react($1, '👍')`, [m1]))
check('chat: second tap removes reaction', JSON.stringify((await msg(m1)).reactions) === '{}')

const r1 = await send(A, groupChat, 'reply', [], d1)
check('chat: reply to another chat dropped', (await msg(r1)).reply_to === null)

const readMark = async () => (await q(`select read_until from public.chat_members where conversation_id = $1 and user_id = $2`, [groupChat, B])).rows[0].read_until
await as(B, () => q(`select public.chat_mark_read($1, now())`, [groupChat]))
const mark = await readMark()
await as(B, () => q(`select public.chat_mark_read($1, '2000-01-01')`, [groupChat]))
check('chat: read mark never goes back', (await readMark()).getTime() === mark.getTime())
await as(B, () => q(`select public.chat_mark_read($1, '2999-01-01')`, [groupChat]))
check('chat: read mark never passes now', (await readMark()) <= new Date())

check('chat: direct insert blocked', !!(await fails_(() => as(A, () => q(`insert into public.chat_messages (conversation_id, body) values ($1, 'x')`, [groupChat])))))
check('chat: direct update blocked', (await as(A, () => q(`update public.chat_messages set body = 'x'`))).affectedRows === 0)
check('chat: realtime on messages and members',
  (await q(`select count(*)::int as n from pg_publication_tables where pubname = 'supabase_realtime' and tablename in ('chat_messages', 'chat_members')`)).rows[0].n === 2)

await as(B, () => q(`delete from public.group_members where user_id = $1`, [B]))
check('after leaving, B no longer sees A stats', (await as(B, () => q(`select * from public.daily_stats`))).rows.length === 0)
const afterLeave = await chats(B)
check('chat: after leaving, B keeps only the direct', afterLeave.length === 1 && afterLeave[0].kind === 'direct')
check('chat: after leaving, B cannot read group messages', (await as(B, () => q(`select * from public.chat_messages where conversation_id = $1`, [groupChat]))).rows.length === 0)
await as(B, () => q(`select * from public.join_group($1)`, [code]))
check('chat: rejoining brings the group chat back', (await chats(B)).length === 2)
await as(B, () => q(`delete from public.group_members where user_id = $1`, [B]))

const before = (await q(`select updated_at from public.daily_stats where user_id=$1`, [A])).rows[0].updated_at
await new Promise(r => setTimeout(r, 20))
await as(A, () => q(`update public.daily_stats set steps = 9500 where user_id=$1`, [A]))
const after = (await q(`select updated_at from public.daily_stats where user_id=$1`, [A])).rows[0].updated_at
check('updated_at touched', after > before)

await as(A, () => q(`insert into storage.objects (bucket_id, name) values ('profile-images', $1)`, [`${A}/avatar.jpg`]))
err = null
try { await as(B, () => q(`insert into storage.objects (bucket_id, name) values ('profile-images', $1)`, [`${A}/cover.jpg`])) } catch (e) { err = e.message }
check('B cannot upload into A image folder', !!err)
check('B cannot delete A avatar', (await as(B, () => q(`delete from storage.objects where name like $1`, [`${A}/%`]))).affectedRows === 0)
err = null
try { await as(A, () => q(`update public.profiles set cover_color = 'red' where id=$1`, [A])) } catch (e) { err = e.message }
check('bad cover color rejected', !!err)

await as(A, () => q(`update public.daily_stats set nap_minutes = 30 where user_id=$1`, [A]))
check('nap duration saved', (await as(A, () => q(`select nap_minutes from public.daily_stats where user_id=$1`, [A]))).rows[0].nap_minutes === 30)
await as(A, () => q(`update public.daily_stats set sleep_minutes = 450 where user_id=$1`, [A]))
check('sleep update preserves naps', (await as(A, () => q(`select nap_minutes from public.daily_stats where user_id=$1`, [A]))).rows[0].nap_minutes === 30)
check('B cannot change A naps', (await as(B, () => q(`update public.daily_stats set nap_minutes = 60 where user_id=$1`, [A]))).affectedRows === 0)
for (const minutes of [-1, 961]) {
  err = null
  try { await as(A, () => q(`update public.daily_stats set nap_minutes = $1 where user_id=$2`, [minutes, A])) } catch (e) { err = e.message }
  check(`invalid nap duration ${minutes} rejected`, !!err)
}

// --- Push subscriptions ---------------------------------------------------------------------------
const subscribe = (uid, endpoint, kind = 'web') =>
  as(uid, () => q(`select public.push_subscribe($1, $2, $3, $4)`, [kind, endpoint, kind === 'web' ? 'p' : null, kind === 'web' ? 'a' : null]))
await subscribe(A, 'https://push.example/a')
await subscribe(B, 'fcm-token-b', 'fcm')
check('push: own device readable', (await as(A, () => q(`select * from public.push_subscriptions`))).rows.length === 1)
check('push: no direct writes', !!(await fails_(() => as(A, () => q(`insert into public.push_subscriptions (user_id, kind, endpoint) values ($1, 'fcm', 'x')`, [A])))))
check('push: web device needs keys', !!(await fails_(() => as(C, () => q(`select public.push_subscribe('web', 'https://push.example/c')`)))))
check('push: other users devices hidden', (await as(C, () => q(`select * from public.push_subscriptions`))).rows.length === 0)
const recipients = async (id) => (await q(`select public.push_recipients($1) as u`, [id])).rows.map((r) => r.u).sort()
const pd = await send(A, dm, 'push me')
check('push: direct message goes to the other person, not the author', JSON.stringify(await recipients(pd)) === JSON.stringify([B]))
check('push: plain group message goes to nobody', (await recipients(await send(A, groupChat, 'hello all'))).length === 0)
check('push: nothing for someone who left the group', (await recipients(await send(A, groupChat, 'hey', [B]))).length === 0)
await as(B, () => q(`select * from public.join_group($1)`, [code]))
check('push: group mention goes to the mentioned person', JSON.stringify(await recipients(await send(A, groupChat, 'hey', [B]))) === JSON.stringify([B]))
check('push: own message never pushed back', (await recipients(await send(B, dm, 'reply'))).length === 1)
await subscribe(C, 'https://push.example/a') // same browser, another account
check('push: a device moves to the account that signed in', (await q(`select user_id from public.push_subscriptions where endpoint = 'https://push.example/a'`)).rows[0].user_id === C)
await as(A, () => q(`select public.push_unsubscribe('fcm-token-b')`))
check('push: cannot remove another user device', (await q(`select 1 from public.push_subscriptions where endpoint = 'fcm-token-b'`)).rows.length === 1)
await as(B, () => q(`select public.push_unsubscribe('fcm-token-b')`))
check('push: remove own device', (await q(`select 1 from public.push_subscriptions where endpoint = 'fcm-token-b'`)).rows.length === 0)
check('push: secret hidden from users', !!(await fails_(() => as(A, () => q(`select public.push_secret()`)))))

console.log(fails ? `${fails} FAILED` : 'ALL PASSED')
process.exit(fails ? 1 : 0)
