// GET: profile-timezone day boundaries. POST: ingest daily Health totals.
// Called by the iOS Shortcut. Auth: "Authorization: Bearer wfl_<64 hex>" personal token (stored hashed).
// Body: { "steps": 9488, "flights"?: 12, "sleep_start": ISO8601, "sleep_end": ISO8601, "sleep_minutes"?: 455, "date"?: "YYYY-MM-DD" }
// Idempotent: re-sending the same data just rewrites the same row. Steps/flights go to the synced side (the higher of entered and synced counts); a manual sleep is never overwritten.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { validate } from './validate.ts'
import { syncContext } from './context.ts'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  if (req.method !== 'POST' && req.method !== 'GET') return json(405, { error: 'Use GET or POST.' })

  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? ''
  if (!/^wfl_[0-9a-f]{64}$/.test(token)) return json(401, { error: 'Missing or malformed token.' })

  let body: unknown
  if (req.method === 'POST') {
    const raw = await req.text()
    if (raw.length > 10_000) return json(413, { error: 'Body too large.' })
    try { body = JSON.parse(raw) }
    catch { return json(400, { error: 'Body must be JSON.' }) }
  }

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })

  const { data: tok, error: tokenError } = await sb.from('api_tokens').select('id, user_id').eq('token_hash', await sha256(token)).maybeSingle()
  if (tokenError) return json(503, { error: 'Could not verify connection. Retry later.' })
  if (!tok) return json(401, { error: 'Invalid or revoked token.' })

  const { data: profile, error: profileError } = await sb.from('profiles').select('timezone').eq('id', tok.user_id).single()
  if (profileError || !profile) return json(503, { error: 'Could not load your profile. Retry later.' })
  let v: ReturnType<typeof validate>
  try {
    if (req.method === 'GET') return json(200, syncContext(profile.timezone))
    v = validate(body, profile.timezone, new Date())
  } catch {
    return json(422, { error: 'Check the timezone in your profile settings.' })
  }
  if (!v.ok) return json(422, { error: v.error })

  const { data, error } = await sb.rpc('ingest_apple_health', { p_token_id: tok.id, p_data: v })
  if (error) {
    if (error.message.includes('Invalid or revoked token')) return json(401, { error: 'Invalid or revoked token.' })
    return json(503, { error: 'Could not save data. Retry the same request later.' })
  }
  return json(200, data)
})
