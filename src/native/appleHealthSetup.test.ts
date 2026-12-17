import { afterEach, describe, expect, it, vi } from 'vitest'
import { APPLE_SHORTCUT_DOWNLOAD, appleShortcutInstallUrl, appleShortcutRunUrl, consumeAppleHealthReturn, readAppleSetup, readAutoSync, receiptSince, saveAppleSetup, saveAutoSync, shortcutFileUrl, shortcutInstallHref, type AppleShortcutConfiguration } from './appleHealthSetup'

afterEach(() => vi.unstubAllGlobals())
const config: AppleShortcutConfiguration = {
  version: 1, token: `wfl_${'a'.repeat(64)}`,
  endpoint: 'https://example.supabase.co/functions/v1/ingest-health', timezone: 'Asia/Calcutta',
}

describe('Apple Health automatic setup', () => {
  it('only installs from an actual Apple share-link shape', () => {
    const link = `https://www.icloud.com/shortcuts/${'a'.repeat(32)}`
    expect(appleShortcutInstallUrl(link)).toBe(link)
    for (const invalid of [undefined, '', 'shortcuts://create-shortcut', 'https://evil.test/shortcuts/abc', `${link}?token=secret`, `${link}#secret`, link.replace('www.icloud.com', 'www.icloud.com.evil.test'), link.replace('https:', 'http:')]) expect(appleShortcutInstallUrl(invalid)).toBeNull()
  })
  it('never links a Home Screen app to the raw shortcut file', () => {
    const link = `https://www.icloud.com/shortcuts/${'a'.repeat(32)}`
    expect(shortcutInstallHref(link, true)).toBe(link)
    expect(shortcutInstallHref(link, false)).toBe(link)
    expect(shortcutInstallHref(null, true)).toBeNull()
    expect(shortcutInstallHref(null, false)).toBe(APPLE_SHORTCUT_DOWNLOAD)
    expect(shortcutFileUrl('https://winner.test')).toBe(new URL(APPLE_SHORTCUT_DOWNLOAD, 'https://winner.test').href)
    expect(shortcutFileUrl('https://winner.test')).toMatch(/^https:\/\/winner\.test\/.*\.shortcut\?v=\d+$/)
  })
  it('passes configuration to Shortcuts without asking the user to copy or type it', () => {
    const url = new URL(appleShortcutRunUrl('https://winner.test/winner/settings?login=secret#private', config))
    expect(url.protocol).toBe('shortcuts:')
    expect(url.hostname).toBe('x-callback-url')
    expect(url.searchParams.get('name')).toBe('Winner for Life sync')
    expect(url.searchParams.get('input')).toBe('text')
    expect(JSON.parse(url.searchParams.get('text')!)).toEqual(config)
    for (const field of ['x-success', 'x-cancel', 'x-error']) {
      const back = new URL(url.searchParams.get(field)!)
      expect(back.origin + back.pathname).toBe('https://winner.test/winner/settings')
      expect([...back.searchParams.keys()]).toEqual(['healthReturn'])
      expect(back.hash).toBe('')
      expect(back.href).not.toContain(config.token)
    }
  })
  it('runs an existing shortcut without resending account credentials', () => {
    const url = new URL(appleShortcutRunUrl('https://winner.test/'))
    expect(url.searchParams.has('text')).toBe(false)
    expect(url.searchParams.has('input')).toBe(false)
  })
  it('uses percent-encoded spaces for Apple, which does not decode form-style plus signs', () => {
    const href = appleShortcutRunUrl('https://winner.test/my+app/settings', config)
    // Deliberately avoid URLSearchParams: its form decoding masked this iOS regression.
    const query = Object.fromEntries(href.slice(href.indexOf('?') + 1).split('&').map((part) => {
      const [key, value] = part.split('=')
      return [decodeURIComponent(key), decodeURIComponent(value)]
    }))
    expect(query.name).toBe('Winner for Life sync')
    expect(href).toContain('name=Winner%20for%20Life%20sync')
    expect(href).not.toContain('+')
    expect(JSON.parse(query.text)).toEqual(config)
    expect(new URL(query['x-success']).pathname).toBe('/my+app/settings')
  })
  it('leaves out the https callbacks for the Home Screen app, which would open Safari', () => {
    const url = new URL(appleShortcutRunUrl('https://winner.test/winner/', config, false))
    for (const field of ['x-success', 'x-cancel', 'x-error']) expect(url.searchParams.has(field)).toBe(false)
    expect(JSON.parse(url.searchParams.get('text')!)).toEqual(config)
  })
  it('accepts a receipt that is newer than the moment Winner opened, within clock skew', () => {
    const open = Date.parse('2026-12-16T10:00:00Z')
    const at = (iso: string | null) => [{ last_used_at: iso }]
    expect(receiptSince(at('2026-12-16T10:00:05Z'), open)).toBe(true)
    expect(receiptSince(at('2026-12-16T09:59:50Z'), open)).toBe(true)
    expect(receiptSince(at('2026-12-16T09:59:30Z'), open)).toBe(false)
    expect(receiptSince(at(null), open)).toBe(false)
    expect(receiptSince([], open)).toBe(false)
  })
  it('remembers the automation state per account and ignores junk', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) })
    expect(readAutoSync('alice')).toBeNull()
    saveAutoSync('alice', 'testing')
    expect(readAutoSync('alice')).toBe('testing')
    expect(readAutoSync('bob')).toBeNull()
    saveAutoSync('alice', 'on')
    expect(readAutoSync('alice')).toBe('on')
    values.set('wfl:health:auto:alice', 'maybe')
    expect(readAutoSync('alice')).toBeNull()
    saveAutoSync('alice', null)
    expect(values.size).toBe(0)
    vi.stubGlobal('localStorage', { getItem: () => { throw Error() }, setItem: () => { throw Error() }, removeItem: () => { throw Error() } })
    expect(readAutoSync('alice')).toBeNull()
    expect(() => saveAutoSync('alice', 'on')).not.toThrow()
  })
  it('rejects insecure endpoints and invalid credentials before handoff', () => {
    for (const changed of [{ token: 'invalid' }, { endpoint: 'http://example.test/functions/v1/ingest-health' }, { endpoint: 'https://example.test/other' }, { endpoint: `${config.endpoint}?secret=value` }, { timezone: 'not/a/timezone' }]) {
      expect(() => appleShortcutRunUrl('https://winner.test/', { ...config, ...changed })).toThrow()
    }
    expect(() => appleShortcutRunUrl('javascript:alert(1)', config)).toThrow()
  })
  it('resumes per account without persisting the secret', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) })
    saveAppleSetup('alice', { step: 'waiting', tokenId: 'connection-id' })
    expect(readAppleSetup('alice')).toEqual({ step: 'waiting', tokenId: 'connection-id' })
    expect(readAppleSetup('bob')).toBeNull()
    expect([...values.values()].join('')).not.toContain('wfl_')
    saveAppleSetup('alice', null)
    expect(readAppleSetup('alice')).toBeNull()
    values.set('wfl:health:setup:alice', '{invalid')
    expect(readAppleSetup('alice')).toBeNull()
    values.set('wfl:health:setup:alice', JSON.stringify({ step: 'waiting' }))
    expect(readAppleSetup('alice')).toBeNull()
    // Install first: a reset or a new connection starts here, never at Connect.
    saveAppleSetup('alice', { step: 'add' })
    expect(readAppleSetup('alice')).toEqual({ step: 'add' })
  })
  it('still works when browser storage is unavailable', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw Error() }, setItem: () => { throw Error() } })
    expect(readAppleSetup('alice')).toBeNull()
    expect(() => saveAppleSetup('alice', { step: 'connect' })).not.toThrow()
  })
  it('strips shortcut output from callback URLs and treats return as navigation only', () => {
    const replaceState = vi.fn()
    vi.stubGlobal('window', {
      location: { href: 'https://winner.test/winner/settings?healthReturn=returned&result=private&errorMessage=private&errorCode=1&keep=yes' },
      history: { state: { idx: 1 }, replaceState },
    })
    expect(consumeAppleHealthReturn()).toBe('returned')
    expect(replaceState).toHaveBeenCalledWith({ idx: 1 }, '', 'https://winner.test/winner/settings?keep=yes')
  })
})
