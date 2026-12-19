import { describe, expect, it, vi } from 'vitest'
// Do not initialize native plugins or a repository in these pure contract tests.
vi.mock('../data/repo', () => ({ repo: {} }))
import { APPLE_AUTOMATION_LABEL, createAutomationKey, hasNewAppleSync, latestAppleSync, prepareAppleSync, readHealthPreferences, saveHealthPreferences, validSyncTimes } from './appleHealth'
import { repo } from '../data/repo'
import type { ApiToken } from '../domain/types'

const token = (id: string, receipt: string | null): ApiToken => ({ id, label: 'iPhone', created_at: '2026-12-07T00:00:00Z', last_used_at: receipt })

describe('Apple Health setup and receipts', () => {
  it('does not treat token creation, revocation or return from Shortcuts as a successful sync', () => {
    const before = [token('a', null)]
    expect(hasNewAppleSync(before, before)).toBe(false)
    expect(hasNewAppleSync(before, [token('b', null)])).toBe(false)
    expect(hasNewAppleSync(before, [])).toBe(false)
    expect(hasNewAppleSync(before, [token('a', '2026-12-07T10:00:00Z')])).toBe(true)
    expect(hasNewAppleSync(before, [token('b', '2026-12-07T10:00:00Z')])).toBe(false)
    expect(hasNewAppleSync([token('a', '2026-12-07T10:00:00Z')], [token('a', '2026-12-06T10:00:00Z')])).toBe(false)
  })
  it('finds the newest server receipt regardless of token creation order', () => {
    expect(latestAppleSync([token('a', null), token('b', '2026-12-07T10:00:00Z'), token('c', '2026-12-06T10:00:00Z')])).toBe('2026-12-07T10:00:00Z')
    expect(latestAppleSync([])).toBeNull()
  })
  it('requires two different valid local times', () => {
    expect(validSyncTimes('09:00', '21:00')).toBe(true)
    for (const [a, b] of [['09:00', '09:00'], ['24:00', '21:00'], ['', '21:00'], ['09:00', '21:60']]) expect(validSyncTimes(a, b)).toBe(false)
  })
  it('isolates preferences by account and recovers from corrupted storage', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value) })
    try {
      const prefs = { device: 'iphone' as const, morning: '08:30', evening: '22:00', automationConfirmed: true }
      saveHealthPreferences('a', prefs)
      expect(readHealthPreferences('a', 'manual')).toEqual(prefs)
      expect(readHealthPreferences('b', 'android').device).toBe('android')
      values.set('wfl:health:preferences:a', '{broken')
      expect(readHealthPreferences('a', 'iphone').automationConfirmed).toBe(false)
    } finally { vi.unstubAllGlobals() }
  })
  it('hands Shortcuts a fresh key and keeps only the last Apple Health key that delivered data', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co')
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('window', { location: { href: 'https://winner.test/' }, matchMedia: () => ({ matches: false }) })
    const apple = (id: string, receipt: string | null): ApiToken => ({ ...token(id, receipt), label: 'Apple Health' })
    const revoked: string[] = []
    const fresh = apple('new', null)
    Object.assign(repo, {
      listTokens: async () => [apple('old', '2026-12-17T10:00:00Z'), apple('last', '2026-12-18T10:00:00Z'), apple('unused', null), { ...token('android', '2026-12-18T11:00:00Z'), label: 'Android steps' }],
      revokeToken: async (id: string) => { revoked.push(id) },
      createAppleHealthConnection: async () => ({ token: `wfl_${'b'.repeat(64)}`, connection: fresh }),
    })
    const { before, url } = await prepareAppleSync('Europe/Rome')
    expect(revoked.sort()).toEqual(['old', 'unused'])  // never the Android key, never the last one that synced
    expect(before.map((t) => t.id)).toEqual(['last', 'new'])
    const input = JSON.parse(new URL(url).searchParams.get('text')!)
    expect(input).toEqual({ version: 1, endpoint: 'https://example.supabase.co/functions/v1/ingest-health', token: `wfl_${'b'.repeat(64)}`, timezone: 'Europe/Rome' })
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
  it('replaces only the previous automation key, and Sync now never revokes it', async () => {
    const auto = { ...token('auto', '2026-12-18T09:00:00Z'), label: APPLE_AUTOMATION_LABEL }
    const revoked: string[] = []
    Object.assign(repo, {
      listTokens: async () => [auto, { ...token('sync', null), label: 'Apple Health' }],
      revokeToken: async (id: string) => { revoked.push(id) },
      createToken: async (label: string) => `key for ${label}`,
    })
    expect(await createAutomationKey()).toBe(`key for ${APPLE_AUTOMATION_LABEL}`)
    expect(revoked).toEqual(['auto'])
    expect(APPLE_AUTOMATION_LABEL).not.toBe('Apple Health')
  })
})
