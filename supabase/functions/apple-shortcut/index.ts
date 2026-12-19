// GET /functions/v1/apple-shortcut/Winner%20for%20Life%20sync.shortcut?key=wfl_<64 hex>
// Returns the Winner shortcut with this automatic sync key already inside, signed so iOS can add it.
// Opened in Safari from the install link Winner copies. Only a live "Apple Health automatic" key gets a file.
// The key is sent to the public signing service (sign.shortcuty.app) inside the file: accepted by the owner
// for this private app; a key can only write its owner's activity and is revoked by creating a new one.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { AUTOMATION_LABEL, personalShortcut } from './personal.ts'

const SIGNER = 'https://sign.shortcuty.app/api/v1/sign?response=json'
const FILE_NAME = 'Winner for Life sync.shortcut'

const text = (status: number, body: string) =>
  new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })

async function sha256(value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function sign(plist: string): Promise<Uint8Array | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const form = new FormData()
    form.append('file', new Blob([plist], { type: 'application/octet-stream' }), FILE_NAME)
    const res = await fetch(SIGNER, { method: 'POST', body: form }).catch(() => null)
    if (res && (res.status === 429 || res.status === 503)) { await new Promise((r) => setTimeout(r, 1500)); continue }
    if (!res?.ok) return null
    const body = await res.json().catch(() => null)
    const encoded = body?.success && body.file?.content_base64
    if (typeof encoded !== 'string') return null
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
    // A signed shortcut is an Apple Encrypted Archive.
    return new TextDecoder().decode(bytes.slice(0, 4)) === 'AEA1' ? bytes : null
  }
  return null
}

Deno.serve(async (req) => {
  if (req.method !== 'GET') return text(405, 'Open this link in Safari.')
  const key = new URL(req.url).searchParams.get('key') ?? ''
  const plist = personalShortcut(key)
  if (!plist) return text(400, 'This install link is incomplete. Copy it again from Winner.')

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: token, error } = await sb.from('api_tokens').select('label').eq('token_hash', await sha256(key)).maybeSingle()
  if (error) return text(503, 'Winner could not check this link. Try again in a minute.')
  if (token?.label !== AUTOMATION_LABEL) return text(401, 'This install link is no longer valid. Create a new one in Winner.')

  const signed = await sign(plist)
  if (!signed) return text(502, 'The shortcut could not be prepared right now. Try again in a minute.')
  return new Response(signed, {
    headers: {
      'content-type': 'application/octet-stream',
      'content-disposition': `attachment; filename="${FILE_NAME}"`,
      'cache-control': 'no-store',
    },
  })
})
