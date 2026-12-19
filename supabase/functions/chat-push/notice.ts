// What a chat push says. Pure, so it is unit tested (chat-push.test.ts).

const TAG = /@\[([^\]\n]{1,40})\]\(u:([\w-]{1,64})\)/g

export interface Notice {
  title: string
  body: string
  /** App path to open, relative to the app's base URL. */
  path: string
  /** Same tag as the in-app notification (src/app/chat.tsx), so one replaces the other. */
  tag: string
}

export function chatNotice(m: { conversation_id: string; body: string }, author: string, group: string | null): Notice {
  const text = m.body.replace(TAG, '@$1').replace(/\s+/g, ' ').trim()
  return {
    title: group ? `${author} in ${group}` : author,
    body: text.length > 140 ? `${text.slice(0, 139)}…` : text,
    path: `chat/${m.conversation_id}`,
    tag: `chat-${m.conversation_id}`,
  }
}

const b64url = (bytes: Uint8Array | string) =>
  btoa(typeof bytes === 'string' ? bytes : String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Signed JWT that Google trades for an FCM access token (service account flow, RS256). */
export async function serviceAccountJwt(account: { client_email: string; private_key: string }, now = Date.now()): Promise<string> {
  const pem = account.private_key.replace(/-----[^-]+-----|\s/g, '')
  const key = await crypto.subtle.importKey(
    'pkcs8',
    Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const iat = Math.floor(now / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(
    JSON.stringify({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat,
      exp: iat + 3600,
    }),
  )
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claims}`))
  return `${head}.${claims}.${b64url(new Uint8Array(sig))}`
}
