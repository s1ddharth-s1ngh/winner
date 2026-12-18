import { describe, expect, it } from 'vitest'
import { validate } from './validate'

const TZ = 'Europe/Rome'
const now = new Date('2026-11-14T10:00:00Z') // 11:00 in Rome

describe('ingest-health validate', () => {
  it('passes the Android source through and rejects any other', () => {
    expect(validate({ source: 'health_connect', date: '2026-11-14', steps: 4200 }, TZ, now)).toEqual({ ok: true, source: 'health_connect', steps: { date: '2026-11-14', steps: 4200 } })
    expect(validate({ steps: 4200 }, TZ, now)).not.toHaveProperty('source')
    expect(validate({ source: 'garmin', steps: 4200 }, TZ, now).ok).toBe(false)
    expect(validate({ source: 'health_connect' }, TZ, now).ok).toBe(false)
  })
  it('accepts optional measurements alone with fixed units and preserves zero', () => {
    expect(validate({ distance_km: '5.256', active_energy_kcal: 0, weight_kg: 75 }, TZ, now)).toEqual({
      ok: true, metrics: { date: '2026-11-14', values: { distance_km: 5.26, active_energy_kcal: 0, weight_kg: 75 } },
    })
  })
  it('omits absent metrics instead of writing zeros', () => {
    expect(validate({ steps: 123, distance_km: null, weight_kg: '' }, TZ, now)).toEqual({ ok: true, steps: { date: '2026-11-14', steps: 123 } })
    expect(validate({ steps: 123, sleep_start: null, sleep_end: null }, TZ, now).ok).toBe(true)
  })
  it('uses the profile timezone across midnight and daylight saving changes', () => {
    expect(validate({ steps: 123 }, 'Asia/Kolkata', new Date('2026-11-14T23:00:00Z'))).toMatchObject({ steps: { date: '2026-11-15' } })
    expect(validate({ sleep_start: '2026-10-24T23:00:00+02:00', sleep_end: '2026-10-25T07:00:00+01:00' }, TZ, new Date('2026-10-25T10:00:00Z'))).toMatchObject({ sleep: { date: '2026-10-25', minutes: 540 } })
  })
  it.each([
    { distance_km: -1 }, { active_energy_kcal: Infinity }, { resting_heart_rate_bpm: 0 },
    { weight_kg: '10 kg' }, { exercise_minutes: 1441 }, { distance_km: true },
    { steps: '9'.repeat(400) }, { sleep_minutes: 300 },
    { sleep_start: '2026-11-13T22:00:00', sleep_end: '2026-11-14T06:00:00' },
  ])('rejects malformed or unsupported measurement values: %j', (body) => {
    expect(validate(body, TZ, now).ok).toBe(false)
  })
  it('rejects calendar overflow rather than normalizing it', () => {
    expect(validate({ steps: 1, date: '2026-02-30' }, TZ, new Date('2026-03-02T12:00:00Z')).ok).toBe(false)
  })
  it('accepts steps for today and numeric strings', () => {
    expect(validate({ steps: '9488.0' }, TZ, now)).toEqual({ ok: true, steps: { date: '2026-11-14', steps: 9488 } })
  })
  it('accepts flights alone or with steps, on the same date', () => {
    expect(validate({ flights: '12' }, TZ, now)).toEqual({ ok: true, flights: { date: '2026-11-14', flights: 12 } })
    expect(validate({ steps: 9000, flights: 40, date: '2026-11-13' }, TZ, now)).toEqual({
      ok: true,
      steps: { date: '2026-11-13', steps: 9000 },
      flights: { date: '2026-11-13', flights: 40 },
    })
  })
  it('assigns the night to the wake-up date in the user timezone', () => {
    const r = validate({ sleep_start: '2026-11-13T23:10:00+01:00', sleep_end: '2026-11-14T07:05:00+01:00' }, TZ, now)
    expect(r).toMatchObject({ ok: true, sleep: { date: '2026-11-14', minutes: 475 } })
  })
  it('uses sleep_minutes when given, but never more than the span', () => {
    expect(validate({ sleep_start: '2026-11-13T22:00:00Z', sleep_end: '2026-11-14T06:00:00Z', sleep_minutes: 450 }, TZ, now)).toMatchObject({ ok: true, sleep: { minutes: 450 } })
    expect(validate({ sleep_start: '2026-11-13T22:00:00Z', sleep_end: '2026-11-14T06:00:00Z', sleep_minutes: 600 }, TZ, now).ok).toBe(false)
  })
  it.each([
    [{ steps: -1 }, 'negative steps'],
    [{ steps: 250000 }, 'absurd steps'],
    [{ steps: 'lots' }, 'non numeric'],
    [{ steps: 100, date: '2026-11-15' }, 'future date'],
    [{ steps: 100, date: '2026-10-01' }, 'too old'],
    [{ flights: -3 }, 'negative flights'],
    [{ flights: 9000 }, 'absurd flights'],
    [{ steps: 100, flights: 'many' }, 'non numeric flights'],
    [{ sleep_start: '2026-11-14T07:00:00Z' }, 'missing sleep_end'],
    [{ sleep_start: '2026-11-14T07:00:00Z', sleep_end: '2026-11-14T06:00:00Z' }, 'end before start'],
    [{ sleep_start: '2026-11-13T00:00:00Z', sleep_end: '2026-11-14T08:00:00Z' }, 'over 16 hours'],
    [{ sleep_start: '2026-11-14T09:00:00Z', sleep_end: '2026-11-14T12:00:00Z' }, 'ends in the future'],
    [{}, 'empty'],
    [[], 'array'],
  ])('rejects %j (%s)', (body) => {
    expect(validate(body, TZ, now).ok).toBe(false)
  })
})
