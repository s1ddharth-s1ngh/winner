import { describe, expect, it } from 'vitest'
import { applyStatsInput } from '../data/shared'
import { compareHistories } from './compare'
import { summarize } from './leaderboard'
import { buildHistory, scoreDay } from './scoring'
import type { Profile } from './types'

const date = '2026-12-06'
const night = () => applyStatsInput(null, 'u', {
  date, source: 'health_connect', sleep_start: '2026-12-05T23:00:00Z',
  sleep_end: '2026-12-06T07:00:00Z', sleep_minutes: 450,
})

describe('manual naps', () => {
  it('adds nap minutes to actual overnight sleep without changing the night or its score', () => {
    const before = night()
    const after = applyStatsInput(before, 'u', { date, nap_minutes: 30, source: 'manual' })
    const day = scoreDay(date, after, [], 'UTC')
    expect(day.totalSleepMinutes).toBe(480)
    expect(day.napMinutes).toBe(30)
    expect(day.sleep).toEqual(scoreDay(date, before, [], 'UTC').sleep)
    expect(after.sleep_source).toBe('health_connect')
    expect(day.workoutStars).toBe(0)
  })

  it('supports naps without an overnight entry and clearing naps', () => {
    const naps = applyStatsInput(null, 'u', { date, nap_minutes: 45, source: 'manual' })
    expect(scoreDay(date, naps, [], 'UTC')).toMatchObject({ totalSleepMinutes: 45, sleep: null, sleepStars: 0 })
    const cleared = applyStatsInput(naps, 'u', { date, nap_minutes: 0, source: 'manual' })
    expect(scoreDay(date, cleared, [], 'UTC').totalSleepMinutes).toBeNull()
  })

  it('preserves naps through repeated health sync and replaces edited totals', () => {
    const naps = applyStatsInput(night(), 'u', { date, nap_minutes: 30, source: 'manual' })
    const sync = { date, sleep_minutes: 460, source: 'health_connect' as const }
    const synced = applyStatsInput(applyStatsInput(naps, 'u', sync), 'u', sync)
    expect(scoreDay(date, synced, [], 'UTC').totalSleepMinutes).toBe(490)
    const edited = applyStatsInput(synced, 'u', { date, nap_minutes: 60, source: 'manual' })
    expect(scoreDay(date, edited, [], 'UTC').totalSleepMinutes).toBe(520)
  })

  it('keeps legacy nights working and includes nap-only days in sleep averages', () => {
    const stats = [night(), applyStatsInput(null, 'u', { date: '2026-12-07', nap_minutes: 30, source: 'manual' })]
    const history = buildHistory(stats, [], 'UTC', date, '2026-12-07')
    expect(history[0].totalSleepMinutes).toBe(450)
    expect(compareHistories(history, [], '2026-12-07').a.avgSleep7).toBe(240)
    const row = summarize({ profile: { timezone: 'UTC' } as Profile, stats, workouts: [] }, { from: date, to: '2026-12-07' }, '2026-12-07')
    expect(row.avgSleepMinutes).toBe(240)
    expect(row.sleepNights).toBe(1)
  })
})
