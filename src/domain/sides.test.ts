import { describe, expect, it } from 'vitest'
import { applyStatsInput } from '../data/shared'
import { effectiveSide, statSides } from './sides'

describe('entered vs synced steps', () => {
  it('counts the higher value and a tie goes to the entry', () => {
    expect(effectiveSide(3000, 10000, 'ios_shortcut')).toEqual({ value: 10000, source: 'ios_shortcut' })
    expect(effectiveSide(12000, 10000, 'ios_shortcut')).toEqual({ value: 12000, source: 'manual' })
    expect(effectiveSide(5000, 5000, 'ios_shortcut')).toEqual({ value: 5000, source: 'manual' })
    expect(effectiveSide(null, 800, 'health_connect')).toEqual({ value: 800, source: 'health_connect' })
    expect(effectiveSide(null, null, null)).toEqual({ value: null, source: null })
  })

  it('keeps both values and applies the user example: 3000 entered, 10000 from Apple Health', () => {
    let day = applyStatsInput(null, 'me', { date: '2026-12-16', steps: 3000, source: 'manual' })
    expect(day.steps).toBe(3000)
    day = applyStatsInput(day, 'me', { date: '2026-12-16', steps: 10000, source: 'ios_shortcut' })
    expect(day).toMatchObject({ steps: 10000, steps_source: 'ios_shortcut', steps_manual: 3000, steps_synced: 10000 })
    // Entering 12000 afterwards wins, and a later lower sync does not take it back.
    day = applyStatsInput(day, 'me', { date: '2026-12-16', steps: 12000, source: 'manual' })
    expect(day).toMatchObject({ steps: 12000, steps_source: 'manual', steps_synced: 10000 })
    day = applyStatsInput(day, 'me', { date: '2026-12-16', steps: 9000, source: 'ios_shortcut' })
    expect(day).toMatchObject({ steps: 12000, steps_source: 'manual', steps_synced: 9000 })
  })

  it('clearing the entry leaves the synced value, and flights follow the same rule', () => {
    let day = applyStatsInput(null, 'me', { date: '2026-12-16', flights: 40, source: 'manual' })
    day = applyStatsInput(day, 'me', { date: '2026-12-16', flights: 2, source: 'ios_shortcut' })
    expect(day).toMatchObject({ flights: 40, flights_source: 'manual' })
    day = applyStatsInput(day, 'me', { date: '2026-12-16', flights: null, source: 'manual' })
    expect(day).toMatchObject({ flights: 2, flights_source: 'ios_shortcut', flights_manual: null })
  })

  it('reads records from before the split from their effective value and source', () => {
    const old = applyStatsInput(null, 'me', { date: '2026-12-01', source: 'manual' })
    old.steps = 7000
    old.steps_source = 'health_connect'
    delete old.steps_manual
    delete old.steps_synced
    expect(statSides(old, 'steps')).toEqual({ manual: null, synced: 7000 })
    expect(applyStatsInput(old, 'me', { date: '2026-12-01', steps: 8000, source: 'manual' })).toMatchObject({ steps: 8000, steps_source: 'manual', steps_synced: 7000 })
  })
})
