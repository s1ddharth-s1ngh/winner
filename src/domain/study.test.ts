import { describe, expect, it } from 'vitest'
import { compareHistories } from './compare'
import { buildLeaderboard, periodRange } from './leaderboard'
import { buildHistory, scoreDay, studyStars } from './scoring'
import type { Profile, Workout } from './types'

const today = '2026-12-06'
const session = (minutes: number, date = today, type = 'Study'): Workout => ({
  id: `${date}-${minutes}-${type}`, user_id: 'student', date, type,
  duration_min: minutes, note: null, created_at: `${date}T12:00:00Z`,
})
const profile = (id: string): Profile => ({
  id, username: id, timezone: 'UTC', avatar_color: '#123456', avatar_url: null,
  cover_color: null, cover_url: null, created_at: '2026-01-01T00:00:00Z',
})

describe('study scoring', () => {
  it.each([[0, 0], [59, 0], [60, 1], [119, 1], [120, 2], [720, 12], [1440, 24], [1500, 24]])(
    '%i minutes earns %i stars', (minutes, stars) => expect(studyStars(minutes)).toBe(stars),
  )

  it('recognizes a 12-hour exam day without exercise or sleep data', () => {
    expect(scoreDay(today, undefined, [session(720)], 'UTC')).toMatchObject({
      studyMinutes: 720, studySessions: 1, studyStars: 12, total: 12,
      workoutMinutes: 0, workouts: 0, workoutStars: 0,
    })
  })

  it('combines partial hours within a day without double-counting hobbies', () => {
    expect(scoreDay(today, undefined, [session(25), session(35), session(90, today, 'Gym')], 'UTC')).toMatchObject({
      studyMinutes: 60, studySessions: 2, studyStars: 1,
      workoutMinutes: 90, workouts: 1, workoutStars: 1, total: 2,
    })
  })

  it('keeps partial hours in history but never carries them into the next day', () => {
    const history = buildHistory([], [session(45, '2026-12-05'), session(45)], 'UTC', '2026-12-05', today)
    expect(history.map((d) => [d.studyMinutes, d.studyStars])).toEqual([[45, 0], [45, 0]])
  })

  it('recalculates time and stars after deleting a session', () => {
    const sessions = [session(35), session(25)]
    expect(scoreDay(today, undefined, sessions, 'UTC').total).toBe(1)
    expect(scoreDay(today, undefined, sessions.slice(0, 1), 'UTC')).toMatchObject({
      studyMinutes: 35, studySessions: 1, studyStars: 0, total: 0,
    })
    expect(scoreDay(today, undefined, [], 'UTC').studySessions).toBe(0)
  })
})

describe('study comparisons', () => {
  const workouts = [session(30, '2026-11-30'), session(90, '2026-12-01'), session(720), session(600, '2026-12-07')]
  const student = { profile: profile('student'), stats: [], workouts }

  it.each([
    ['today', 720, 1, 12], ['week', 840, 3, 13], ['month', 810, 2, 13],
  ] as const)('aggregates %s and excludes future sessions', (period, minutes, count, stars) => {
    const [row] = buildLeaderboard([student], 'overall', periodRange(period, today), today)
    expect(row).toMatchObject({ rank: 1, studyMinutes: minutes, studySessions: count, studyStars: stars, totalStars: stars })
  })

  it('ranks study by time, including sessions shorter than an hour, and leaves missing data unranked', () => {
    const rows = buildLeaderboard([
      { profile: profile('none'), stats: [], workouts: [] },
      { profile: profile('short'), stats: [], workouts: [session(45)] },
      student,
      { profile: profile('tied'), stats: [], workouts: [session(720)] },
    ], 'study', periodRange('today', today), today)
    expect(rows.map((r) => [r.profile.id, r.rank])).toEqual([['student', 1], ['tied', 1], ['short', 3], ['none', null]])
  })

  it('includes study time and bonus stars in friend comparisons', () => {
    const history = buildHistory([], workouts, 'UTC', '2026-11-30', today)
    const comparison = compareHistories(history, buildHistory([], [], 'UTC', '2026-11-30', today), today)
    expect(comparison.a).toMatchObject({ studyToday: 720, studyWeek: 840, studyMonth: 810, starsWeek: 13, starsMonth: 13 })
    expect(comparison.b).toMatchObject({ studyToday: 0, studyWeek: 0, studyMonth: 0 })
  })
})
