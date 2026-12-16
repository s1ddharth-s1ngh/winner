import { describe, expect, it } from 'vitest'
import { changeFocus, elapsedFocus, focusClock, focusProgress, focusStage, MAX_FOCUS_MS, parseFocus, startFocus } from './focus'

const now = Date.parse('2026-12-09T12:00:00Z')
const timer = () => startFocus('timer', 25, 'Maths', 'Europe/Rome', now)

describe('study clock', () => {
  it('recovers actual elapsed time after background suspension and a reload', () => {
    const restored = parseFocus(JSON.stringify(timer()))!
    expect(elapsedFocus(restored, now + 12 * 60_000)).toBe(12 * 60_000)
    expect(elapsedFocus(restored, now + 60 * 60_000)).toBe(25 * 60_000)
  })
  it('excludes a long pause and survives multiple pause/resume cycles', () => {
    let s = changeFocus(timer(), 'pause', now + 60_000)
    expect(elapsedFocus(s, now + 600_000)).toBe(60_000)
    s = changeFocus(s, 'resume', now + 600_000)
    s = changeFocus(s, 'pause', now + 720_000)
    expect(elapsedFocus(s, now + 800_000)).toBe(180_000)
    s = changeFocus(s, 'resume', now + 800_000)
    expect(elapsedFocus(s, now + 860_000)).toBe(240_000)
  })
  it('finishes at the deadline even if pause is pressed after returning', () => {
    const s = changeFocus(timer(), 'pause', now + 30 * 60_000)
    expect(s.status).toBe('finished')
    expect(s.elapsedMs).toBe(25 * 60_000)
    expect(changeFocus(s, 'resume', now + 40 * 60_000)).toEqual(s)
  })
  it('allows a stopwatch to run beyond an hour but caps forgotten sessions', () => {
    const s = startFocus('stopwatch', 60, '', 'UTC', now)
    expect(elapsedFocus(s, now + 90 * 60_000)).toBe(90 * 60_000)
    expect(elapsedFocus(s, now + MAX_FOCUS_MS * 2)).toBe(MAX_FOCUS_MS)
  })
  it('freezes early finishes and does not count the time spent saving', () => {
    const s = changeFocus(timer(), 'finish', now + 65_000)
    expect(elapsedFocus(s, now + 3_600_000)).toBe(65_000)
    expect(Math.floor(s.elapsedMs / 60_000)).toBe(1)
  })
  it('uses the profile timezone for the session date, including crossing midnight', () => {
    const s = startFocus('timer', 25, '', 'Asia/Kolkata', Date.parse('2026-12-09T23:50:00Z'))
    expect(s.date).toBe('2026-12-10')
  })
  it('rejects corrupt storage and invalid durations', () => {
    for (const value of ['{', '{}', 'null', JSON.stringify({ ...timer(), elapsedMs: -1 }), JSON.stringify({ ...timer(), runningSince: null })]) expect(parseFocus(value)).toBeNull()
    expect(() => startFocus('timer', 0, '', 'UTC', now)).toThrow()
    expect(() => startFocus('timer', 1.5, '', 'UTC', now)).toThrow()
    expect(() => startFocus('timer', 241, '', 'UTC', now)).toThrow()
  })
  it('grows the star by timer target or by one hour for a stopwatch, in four stages plus a full one', () => {
    expect(focusProgress(timer(), 10 * 60_000)).toBeCloseTo(.4)
    expect(focusProgress({ mode: 'stopwatch', targetMs: MAX_FOCUS_MS }, 30 * 60_000)).toBe(.5)
    expect(focusProgress({ mode: 'stopwatch', targetMs: MAX_FOCUS_MS }, 5 * 3_600_000)).toBe(1)
    expect([0, .24, .25, .74, .99, 1].map(focusStage)).toEqual([0, 0, 1, 2, 3, 4])
  })
  it('does not go negative after clock corrections and formats long sessions', () => {
    expect(elapsedFocus(timer(), now - 1000)).toBe(0)
    expect(focusClock(0)).toBe('00:00')
    expect(focusClock(3_661_000)).toBe('01:01:01')
  })
})
