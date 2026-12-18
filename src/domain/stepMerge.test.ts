import { describe, expect, it } from 'vitest'
import { higherByDate, shouldWriteSynced } from './stepMerge'

describe('higherByDate', () => {
  it('keeps the higher count per day and every day from either side', () => {
    const merged = higherByDate(new Map([['2026-12-17', 4000], ['2026-12-18', 900]]), new Map([['2026-12-18', 2500], ['2026-12-16', 70]]))
    expect([...merged]).toEqual([['2026-12-17', 4000], ['2026-12-18', 2500], ['2026-12-16', 70]])
  })

  it('does not change its inputs', () => {
    const a = new Map([['2026-12-18', 1]])
    higherByDate(a, new Map([['2026-12-18', 2]]))
    expect(a.get('2026-12-18')).toBe(1)
  })
})

describe('shouldWriteSynced', () => {
  it('writes a first value and a higher value', () => {
    expect(shouldWriteSynced(null, 1200)).toBe(true)
    expect(shouldWriteSynced(0, 1)).toBe(true)
    expect(shouldWriteSynced(1000, 1200)).toBe(true)
  })

  it('skips an unchanged value', () => {
    expect(shouldWriteSynced(1200, 1200)).toBe(false)
  })

  it('never lowers a count, whoever wrote it (Garmin, an earlier sync, a phone before a reinstall)', () => {
    expect(shouldWriteSynced(9000, 4000)).toBe(false)
    expect(shouldWriteSynced(8000, 300)).toBe(false)
  })
})
