import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DailyStat } from '../domain/types'

const repo = vi.hoisted(() => ({ kind: 'local', listStats: vi.fn(), saveStats: vi.fn(), listTokens: vi.fn(), createToken: vi.fn(), revokeToken: vi.fn() }))
const health = vi.hoisted(() => ({
  isAvailable: vi.fn(),
  checkAuthorization: vi.fn(),
  queryAggregated: vi.fn(),
  readSamples: vi.fn(),
}))
const phone = vi.hoisted(() => ({ sync: vi.fn(), status: vi.fn(), configureUpload: vi.fn(), clearUpload: vi.fn() }))
vi.mock('../data/repo', () => ({ repo }))
vi.mock('@capgo/capacitor-health', () => ({ Health: health }))
vi.mock('@capacitor/app', () => ({ App: {} }))
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android' }, registerPlugin: () => phone }))
import { disableBackgroundUpload, syncHealth } from './health'

const TZ = 'Europe/Rome'
const NOW = new Date('2026-12-18T10:00:00Z') // 11:00 in Rome
const phoneState = (days: Record<string, number>, permission = 'granted') => ({ available: true, permission, days })
const stat = (patch: Partial<DailyStat>): DailyStat => ({
  user_id: 'u', date: '2026-12-18', steps: null, steps_source: null, flights: null, flights_source: null,
  sleep_start: null, sleep_end: null, sleep_minutes: null, sleep_source: null, updated_at: '', ...patch,
})

function connectHealthConnect(stepsByDay: Record<string, number> = {}) {
  health.isAvailable.mockResolvedValue({ available: true })
  health.checkAuthorization.mockResolvedValue({ readAuthorized: ['steps'] })
  health.queryAggregated.mockImplementation(async ({ startDate }: { startDate: string }) => {
    const date = new Date(new Date(startDate).getTime() + 3_600_000).toISOString().slice(0, 10) // Rome midnight is 23:00 or 22:00 UTC of the day before
    return { samples: date in stepsByDay ? [{ startDate, endDate: startDate, value: stepsByDay[date] }] : [] }
  })
  health.readSamples.mockResolvedValue({ samples: [] })
}

const store = new Map<string, string>()

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  store.clear()
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) })
  repo.kind = 'local'
  repo.listStats.mockResolvedValue([])
  health.isAvailable.mockResolvedValue({ available: false })
})

describe('syncHealth on Android', () => {
  it('saves what the phone counted when Health Connect is not set up', async () => {
    phone.sync.mockResolvedValue(phoneState({ '2026-12-17': 8000, '2026-12-18': 1500 }))
    expect(await syncHealth('u', TZ, 3)).toBe(2)
    expect(repo.saveStats).toHaveBeenCalledWith({ date: '2026-12-17', steps: 8000, source: 'health_connect' })
    expect(repo.saveStats).toHaveBeenCalledWith({ date: '2026-12-18', steps: 1500, source: 'health_connect' })
  })

  it('keeps the higher of the phone counter and Health Connect for each day', async () => {
    phone.sync.mockResolvedValue(phoneState({ '2026-12-17': 8000, '2026-12-18': 1500 }))
    connectHealthConnect({ '2026-12-17': 5000, '2026-12-18': 6200 })
    await syncHealth('u', TZ, 3)
    expect(repo.saveStats).toHaveBeenCalledWith({ date: '2026-12-17', steps: 8000, source: 'health_connect' })
    expect(repo.saveStats).toHaveBeenCalledWith({ date: '2026-12-18', steps: 6200, source: 'health_connect' })
  })

  it('asks Health Connect for exact local days, never past now', async () => {
    phone.sync.mockResolvedValue(phoneState({}))
    connectHealthConnect()
    await syncHealth('u', TZ, 2)
    const ranges = health.queryAggregated.mock.calls.map(([q]) => [q.startDate, q.endDate])
    expect(ranges).toEqual([
      ['2026-12-16T23:00:00.000Z', '2026-12-17T23:00:00.000Z'],
      ['2026-12-17T23:00:00.000Z', '2026-12-18T10:00:00.000Z'],
    ])
  })

  it('writes nothing for an unchanged day and ignores days outside the window', async () => {
    phone.sync.mockResolvedValue(phoneState({ '2026-12-18': 1500, '2026-12-10': 9000 }))
    repo.listStats.mockResolvedValue([stat({ steps: 1500, steps_synced: 1500, steps_source: 'health_connect', synced_source: 'health_connect' })])
    expect(await syncHealth('u', TZ, 3)).toBe(0)
    expect(repo.saveStats).not.toHaveBeenCalled()
  })

  it('does not lower a count that an earlier sync wrote, e.g. after the app was reinstalled', async () => {
    phone.sync.mockResolvedValue(phoneState({ '2026-12-18': 300 }))
    repo.listStats.mockResolvedValue([stat({ steps: 8000, steps_synced: 8000, steps_source: 'health_connect', synced_source: 'health_connect' })])
    await syncHealth('u', TZ, 3)
    expect(repo.saveStats).not.toHaveBeenCalled()
  })

  it('does not replace a higher Garmin count with a lower phone count', async () => {
    phone.sync.mockResolvedValue(phoneState({ '2026-12-18': 4000 }))
    repo.listStats.mockResolvedValue([stat({ steps: 9000, steps_synced: 9000, steps_source: 'garmin', synced_source: 'garmin' })])
    await syncHealth('u', TZ, 3)
    expect(repo.saveStats).not.toHaveBeenCalled()
  })

  it('does nothing when neither the phone counter nor Health Connect is on', async () => {
    phone.sync.mockResolvedValue({ available: true, permission: 'prompt', days: {} })
    expect(await syncHealth('u', TZ, 3)).toBe(0)
    expect(repo.saveStats).not.toHaveBeenCalled()
  })

  it('reports a Health Connect failure when the phone counter is off', async () => {
    phone.sync.mockResolvedValue({ available: false, permission: 'denied', days: {} })
    connectHealthConnect()
    health.queryAggregated.mockRejectedValue(new Error('Health Connect denied'))
    await expect(syncHealth('u', TZ, 3)).rejects.toThrow('Health Connect denied')
  })

  it('still saves phone steps when Health Connect fails', async () => {
    phone.sync.mockResolvedValue(phoneState({ '2026-12-18': 700 }))
    connectHealthConnect()
    health.queryAggregated.mockRejectedValue(new Error('Health Connect denied'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await syncHealth('u', TZ, 3)).toBe(1)
    expect(repo.saveStats).toHaveBeenCalledWith({ date: '2026-12-18', steps: 700, source: 'health_connect' })
  })
})

describe('background upload', () => {
  const online = () => {
    repo.kind = 'supabase'
    vi.stubEnv('VITE_SUPABASE_URL', 'https://abc.supabase.co/')
    phone.sync.mockResolvedValue({ ...phoneState({}), upload: false })
    repo.createToken.mockResolvedValue('wfl_token')
    repo.listTokens.mockResolvedValue([])
  }

  it('hands a fresh token to the phone once the server speaks version 2', async () => {
    online()
    phone.configureUpload.mockResolvedValue({ ok: true })
    await syncHealth('u', TZ, 3)
    expect(repo.createToken).toHaveBeenCalledWith(expect.stringMatching(/^Android phone /))
    expect(phone.configureUpload).toHaveBeenCalledWith({ endpoint: 'https://abc.supabase.co/functions/v1/ingest-health', token: 'wfl_token' })
    expect(repo.revokeToken).not.toHaveBeenCalled()
  })

  it('throws the token away when the server is not updated, and does not retry for an hour', async () => {
    online()
    phone.configureUpload.mockResolvedValue({ ok: false })
    repo.listTokens.mockImplementation(async () => [{ id: 't1', label: repo.createToken.mock.calls[0]?.[0] }])
    await syncHealth('u', TZ, 3)
    expect(repo.revokeToken).toHaveBeenCalledWith('t1')
    await syncHealth('u', TZ, 3)
    expect(repo.createToken).toHaveBeenCalledTimes(1)
    vi.setSystemTime(new Date(NOW.getTime() + 61 * 60_000))
    await syncHealth('u', TZ, 3)
    expect(repo.createToken).toHaveBeenCalledTimes(2)
  })

  it('stays off when the user turned it off, when it already runs, and on the demo backend', async () => {
    online()
    store.set('wfl:android:uploadOff', '1')
    await syncHealth('u', TZ, 3)
    store.clear()
    phone.sync.mockResolvedValue({ ...phoneState({}), upload: true })
    await syncHealth('u', TZ, 3)
    store.clear()
    repo.kind = 'local'
    phone.sync.mockResolvedValue({ ...phoneState({}), upload: false })
    await syncHealth('u', TZ, 3)
    expect(repo.createToken).not.toHaveBeenCalled()
  })

  it('turning it off clears the phone and revokes the token', async () => {
    online()
    store.set('wfl:android:uploadLabel', 'Android phone ab12')
    repo.listTokens.mockResolvedValue([{ id: 'mine', label: 'Android phone ab12' }, { id: 'other', label: 'Android phone ffff' }, { id: 'apple', label: 'Apple Health' }])
    await disableBackgroundUpload()
    expect(phone.clearUpload).toHaveBeenCalled()
    expect(repo.revokeToken).toHaveBeenCalledTimes(1)
    expect(repo.revokeToken).toHaveBeenCalledWith('mine')
    expect(store.get('wfl:android:uploadOff')).toBe('1')
  })
})
