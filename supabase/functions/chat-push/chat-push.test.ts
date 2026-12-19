import { describe, expect, it } from 'vitest'
import { chatNotice, serviceAccountJwt } from './notice'

describe('chat push', () => {
  it('shows mentions as names and names the group', () => {
    const n = chatNotice({ conversation_id: 'c1', body: 'hey @[Ann](u:00000000-0000-0000-0000-00000000000a)\n\nrun?' }, 'Bob', 'Early Birds')
    expect(n).toEqual({ title: 'Bob in Early Birds', body: 'hey @Ann run?', path: 'chat/c1', tag: 'chat-c1' })
    expect(chatNotice({ conversation_id: 'c2', body: 'x'.repeat(300) }, 'Bob', null).body).toHaveLength(140)
  })

  it('signs a Google service account JWT that verifies', async () => {
    const pair = await crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['sign', 'verify'],
    )
    const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
    const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(der).toString('base64').replace(/.{64}/g, '$&\n')}\n-----END PRIVATE KEY-----\n`
    const jwt = await serviceAccountJwt({ client_email: 'push@demo.iam.gserviceaccount.com', private_key: pem }, 1_800_000_000_000)
    const [head, claims, sig] = jwt.split('.')
    const decode = (s: string) => Buffer.from(s, 'base64url')
    expect(JSON.parse(decode(claims).toString())).toMatchObject({
      iss: 'push@demo.iam.gserviceaccount.com',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_800_000_000,
      exp: 1_800_003_600,
    })
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pair.publicKey, decode(sig), new TextEncoder().encode(`${head}.${claims}`))
    expect(ok).toBe(true)
  })
})
