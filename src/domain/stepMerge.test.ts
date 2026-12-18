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
  it('writes a first value and a changed value from this phone', () => {
    expect(shouldWriteSynced({ value: null, source: null }, 1200)).toBe(true)
    expect(shouldWriteSynced({ value: 1000, source: 'health_connect' }, 1200)).toBe(true)
    expect(shouldWriteSynced({ value: 1200, source: 'health_connect' }, 900)).toBe(true)
  })

  it('skips an unchanged value', () => {
    expect(shouldWriteSynced({ value: 1200, source: 'health_connect' }, 1200)).toBe(false)
  })

  it('never lowers a higher count from another source', () => {
    expect(shouldWriteSynced({ value: 9000, source: 'garmin' }, 4000)).toBe(false)
    expect(shouldWriteSynced({ value: 9000, source: 'ios_shortcut' }, 4000)).toBe(false)
    expect(shouldWriteSynced({ value: 3000, source: 'garmin' }, 4000)).toBe(true)
  })
})
