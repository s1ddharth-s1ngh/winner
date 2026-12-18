import { describe, expect, it } from 'vitest'
import { syncContext } from './context'

describe('Shortcut sync context', () => {
  it('tells the Android app that the server accepts a source', () => {
    expect(syncContext('Europe/Rome').version).toBeGreaterThanOrEqual(2)
  })
  it('uses the account timezone and bounds today at now', () => {
    const now = new Date('2026-12-07T01:00:00Z')
    const { days } = syncContext('America/Los_Angeles', now)
    expect(days.map((day) => day.date)).toEqual(['2026-12-05', '2026-12-06'])
    expect(new Date(days[1].start * 1000).toISOString()).toBe('2026-12-06T08:00:00.000Z')
    expect(days[1].end * 1000).toBe(now.getTime())
  })
  it('handles both 23-hour and 25-hour days', () => {
    expect(syncContext('Europe/Rome', new Date('2026-03-30T12:00:00Z')).days[0].end - syncContext('Europe/Rome', new Date('2026-03-30T12:00:00Z')).days[0].start).toBe(23 * 3600)
    const { days } = syncContext('Europe/Rome', new Date('2026-10-26T12:00:00Z'))
    expect(days[0].end - days[0].start).toBe(25 * 3600)
  })
  it('handles half-hour offsets, midnight, and year changes', () => {
    const { days } = syncContext('Asia/Kolkata', new Date('2026-12-31T18:30:00Z'))
    expect(days.map((day) => day.date)).toEqual(['2026-12-31', '2027-01-01'])
    expect(days[1].start).toBe(days[1].end)
    expect(days[0].end).toBe(days[1].start)
  })
})
