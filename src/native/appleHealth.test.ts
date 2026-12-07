import { describe, expect, it, vi } from 'vitest'
// Do not initialize native plugins or a repository in these pure contract tests.
vi.mock('../data/repo', () => ({ repo: {} }))
import { hasNewAppleSync, latestAppleSync, readHealthPreferences, saveHealthPreferences, validSyncTimes } from './appleHealth'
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
})
