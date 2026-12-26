import { describe, expect, it } from 'vitest'
import { dueSlots } from './gurudwara'
import { buildLeaderboard } from './leaderboard'
import { stepStars, stepTiers } from './scoring'
import type { DailyStat, Profile, Workout } from './types'

const today = '2026-12-26'

describe('personal step goal', () => {
  it('scales every tier and keeps the default for everyone else', () => {
    expect(stepTiers({ step_goal: 10_000 }).map((t) => t.min)).toEqual([2_500, 5_000, 7_500, 10_000])
    expect(stepTiers({ step_goal: null }).map((t) => t.min)).toEqual([5_000, 10_000, 15_000, 20_000])
  })
  it.each([[2_499, 0], [2_500, 1], [5_000, 2], [7_500, 3], [9_999, 3], [10_000, 4]])('%i steps → %i★ with a 10,000 goal', (steps, stars) =>
    expect(stepStars(steps, { step_goal: 10_000 })).toBe(stars))
  it('counts in the ranking every member sees', () => {
    const member = (id: string, step_goal: number | null) => ({
      profile: { id, username: id, timezone: 'UTC', step_goal } as Profile,
      stats: [{ user_id: id, date: today, steps: 10_000, updated_at: '' } as DailyStat],
      workouts: [],
    })
    const rows = buildLeaderboard([member('normal', null), member('special', 10_000)], 'overall', { from: today, to: today }, today)
    expect(rows.map((r) => [r.profile.id, r.stepsStars])).toEqual([['special', 4], ['normal', 2]])
  })
})

describe('Gurudwara questions', () => {
  const visit = (note: string | null, date = today) => ({ date, type: 'Gurudwara', note }) as Workout
  it.each([
    ['before 06:00', 5 * 60 + 59, []],
    ['from 06:00', 6 * 60, ['Morning']],
    ['before 18:00', 18 * 60 - 1, ['Morning']],
    ['first open in the evening', 18 * 60, ['Morning', 'Evening']],
  ])('%s', (_, minutes, slots) => expect(dueSlots(minutes, today, [], [])).toEqual(slots))
  it('skips answered questions', () => {
    expect(dueSlots(1200, today, [visit('Morning')], [])).toEqual(['Evening'])
    expect(dueSlots(1200, today, [visit('Evening')], ['Morning'])).toEqual([])
    expect(dueSlots(1200, today, [visit('Morning', '2026-12-25'), visit(null)], [])).toEqual(['Morning', 'Evening'])
  })
})
