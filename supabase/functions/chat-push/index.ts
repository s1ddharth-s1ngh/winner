// POST /functions/v1/chat-push — phone notifications for a new chat message, also with the app closed.
// Called only by the chat_messages insert trigger (header x-push-secret: Vault secret "push_secret").
// Who gets one is decided in SQL (public.push_recipients): never the author; group chats only when mentioned.
//
// Secrets (npx supabase secrets set ...):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY  Web Push: iPhone Home Screen app and browsers (npx web-push generate-vapid-keys).
//   VAPID_SUBJECT                        optional "mailto:you@example.com"; defaults to the project URL.
//   FCM_SERVICE_ACCOUNT                  optional, Firebase service account JSON: the Android app.
// Devices the push service reports as gone (uninstalled, permission removed) are deleted.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { chatNotice, serviceAccountJwt, type Notice } from './notice.ts'

interface Device {
  id: string
  kind: 'web' | 'fcm'
  endpoint: string
  p256dh: string | null
  auth: string | null
}
type Result = 'sent' | 'gone' | 'skipped'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY') ?? ''
const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
if (vapidPublic && vapidPrivate)
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') || Deno.env.get('SUPABASE_URL')!, vapidPublic, vapidPrivate)

async function sendWeb(d: Device, n: Notice): Promise<Result> {
  if (!vapidPublic || !vapidPrivate || !d.p256dh || !d.auth) return 'skipped'
  try {
    await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(n), { TTL: 24 * 3600, urgency: 'high' })
    return 'sent'
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode
    if (status === 404 || status === 410) return 'gone'
    throw e
  }
}

const account = (() => {
  try {
    return JSON.parse(Deno.env.get('FCM_SERVICE_ACCOUNT') ?? '') as { project_id: string; client_email: string; private_key: string }
  } catch {
    return null
  }
})()
let fcmToken: Promise<string> | null = null
async function fcmAccessToken(): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: await serviceAccountJwt(account!) }),
  })
  if (!res.ok) throw new Error(`Google token error ${res.status}`)
  return ((await res.json()) as { access_token: string }).access_token
}

async function sendFcm(d: Device, n: Notice): Promise<Result> {
  if (!account) return 'skipped'
  // shortcut: one token per function instance (valid 1 h); instances are short-lived, refresh on 401 if that changes.
  fcmToken ??= fcmAccessToken()
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await fcmToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      message: {
        token: d.endpoint,
        notification: { title: n.title, body: n.body },
        data: { path: n.path, tag: n.tag },
        // Channel "chat" is created by the app (src/native/pushNotifications.ts).
        android: { priority: 'high', notification: { tag: n.tag, channel_id: 'chat' } },
      },
    }),
  })
  if (res.ok) return 'sent'
  const text = await res.text()
  if (res.status === 404 || text.includes('UNREGISTERED')) return 'gone'
  throw new Error(`FCM error ${res.status}: ${text.slice(0, 200)}`)
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' })
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  const { data: secret } = await sb.rpc('push_secret')
  if (typeof secret !== 'string' || secret.length < 16 || req.headers.get('x-push-secret') !== secret) return json(401, { error: 'Bad push secret.' })
  const { message_id } = (await req.json().catch(() => ({}))) as { message_id?: unknown }
  if (typeof message_id !== 'string') return json(400, { error: 'message_id missing.' })

  const { data: users, error } = await sb.rpc('push_recipients', { p_message: message_id })
  if (error) return json(500, { error: error.message })
  if (!users?.length) return json(200, { sent: 0 })

  const { data: m } = await sb.from('chat_messages').select('conversation_id, author_id, body').eq('id', message_id).single()
  if (!m) return json(200, { sent: 0 })
  const { data: conv } = await sb.from('chat_conversations').select('kind, group_id').eq('id', m.conversation_id).single()
  const { data: author } = await sb.from('profiles').select('username').eq('id', m.author_id).maybeSingle()
  const group = conv?.kind === 'group' ? (await sb.from('groups').select('name').eq('id', conv.group_id).maybeSingle()).data?.name ?? 'Group' : null
  const notice = chatNotice(m, author?.username ?? 'Someone', group)

  const { data: devices } = await sb.from('push_subscriptions').select('id, kind, endpoint, p256dh, auth').in('user_id', users as string[])
  const gone: string[] = []
  let sent = 0
  await Promise.all(
    ((devices ?? []) as Device[]).map(async (d) => {
      try {
        const r = await (d.kind === 'web' ? sendWeb(d, notice) : sendFcm(d, notice))
        if (r === 'gone') gone.push(d.id)
        if (r === 'sent') sent++
      } catch (e) {
        console.error(`push to ${d.kind} device failed:`, (e as Error).message)
      }
    }),
  )
  if (gone.length) await sb.from('push_subscriptions').delete().in('id', gone)
  return json(200, { sent, removed: gone.length })
})
