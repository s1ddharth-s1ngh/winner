import { describe, expect, it } from 'vitest'
import { BADGES } from '../config/badges'
import { addDays, dateIn, minutesOfDayIn, startOfWeek, zonedTimeToInstant } from '../lib/dates'
import { compareHistories } from './compare'
import { buildLeaderboard, periodRange } from './leaderboard'
import { findOvertakes } from './overtakes'
import { sleepGoals, validateSleepGoals } from './sleepGoals'
import {
  bedtimeStars,
  buildHistory,
  currentStreak,
  durationStars,
  flightStars,
  longestStreak,
  qualifiesSleep,
  qualifiesSteps,
  scoreSleep,
  stepStars,
} from './scoring'
import type { DailyStat, Profile } from './types'

const TZ = 'Europe/Rome'
const hm = (h: number, m = 0) => h * 60 + m

const stat = (date: string, steps: number | null, bed?: [string, string], wake?: [string, string]): DailyStat => ({
  user_id: 'u',
  date,
  steps,
  steps_source: steps == null ? null : 'manual',
  flights: null,
  flights_source: null,
  sleep_start: bed ? zonedTimeToInstant(bed[0], bed[1], TZ).toISOString() : null,
  sleep_end: wake ? zonedTimeToInstant(wake[0], wake[1], TZ).toISOString() : null,
  sleep_minutes: null,
  sleep_source: bed ? 'manual' : null,
  updated_at: `${date}T10:00:00Z`,
})

describe('dates', () => {
  it('converts local wall time to instant and back, across DST', () => {
    for (const [d, t] of [
      ['2026-03-29', '01:30'], // day DST starts in Rome
      ['2026-10-25', '23:15'],
      ['2026-07-01', '00:05'],
    ]) {
      const i = zonedTimeToInstant(d, t, TZ)
      expect(dateIn(i, TZ)).toBe(d)
      const [h, m] = t.split(':').map(Number)
      expect(minutesOfDayIn(i, TZ)).toBe(hm(h, m))
    }
  })
  it('weeks start on Monday', () => {
    expect(startOfWeek('2026-11-15')).toBe('2026-11-09') // Sunday → Monday
    expect(startOfWeek('2026-11-09')).toBe('2026-11-09')
  })
})

describe('flight stars', () => {
  it.each([
    [null, 0],
    [19, 0],
    [20, 1],
    [40, 2],
    [60, 3],
    [79, 3],
    [80, 4],
    [400, 4],
  ])('%s flights → %s★', (flights, stars) => expect(flightStars(flights)).toBe(stars))
  it('counts toward the day total', () => {
    const [d] = buildHistory([{ ...stat('2026-11-10', 10_000), flights: 40, flights_source: 'manual' }], [], TZ, '2026-11-10', '2026-11-10')
    expect(d).toMatchObject({ stepsStars: 2, flightsStars: 2, total: 4 })
  })
})

describe('step stars', () => {
  it.each([
    [null, 0],
    [4_999, 0],
    [5_000, 1],
    [10_000, 2],
    [15_000, 3],
    [19_999, 3],
    [20_000, 4],
    [40_000, 4],
  ])('%s steps → %s★', (steps, stars) => expect(stepStars(steps)).toBe(stars))
})

describe('hobby stars', () => {
  const session = (type: string, minutes: number, id = type + minutes) => ({ id, user_id: 'u', date: '2026-11-10', type, duration_min: minutes, note: null, created_at: '2026-11-10T10:00:00Z' })
  const score = (ws: ReturnType<typeof session>[]) => buildHistory([], ws, TZ, '2026-11-10', '2026-11-10')[0].workoutStars
  it('earns 1★ per full hour, whatever the hobby', () => {
    expect(score([])).toBe(0)
    expect(score([session('Gym', 300)])).toBe(5)
    expect(score([session('Meditation', 300)])).toBe(5)
    expect(score([session('Meditation', 300), session('Gym', 300)])).toBe(10)
  })
  it('adds up all minutes of the day before rounding down', () => {
    expect(score([session('Gym', 59)])).toBe(0)
    expect(score([session('Gym', 30), session('Meditation', 30)])).toBe(1)
    expect(score([session('Gym', 60, 'a'), session('Gym', 90, 'b')])).toBe(2)
    expect(score([session('Gym', 600, 'a'), session('Run', 600, 'b'), session('Ski', 600, 'c')])).toBe(24)
  })
  it('does not count study', () => {
    expect(score([session('Study', 240)])).toBe(0)
  })
})

describe('bedtime stars', () => {
  it('uses personal goals across midnight, including daytime sleepers', () => {
    expect(bedtimeStars(hm(23), '01:00')).toBe(3)
    expect(bedtimeStars(hm(1), '01:00')).toBe(3)
    expect(bedtimeStars(hm(1, 1), '01:00')).toBe(2)
    expect(bedtimeStars(hm(4), '01:00')).toBe(0)
    expect(bedtimeStars(hm(4, 1), '01:00')).toBe(0)
    expect(bedtimeStars(hm(15), '15:00')).toBe(3)
    expect(bedtimeStars(hm(18), '15:00')).toBe(0)
  })

  it.each([[480, 3], [479, 2], [481, 2], [420, 2], [419, 1], [660, 0], [661, -1]])(
    'scores %s minutes relative to eight hours as %s stars', (minutes, expected) => {
      expect(durationStars(minutes, 480)).toBe(expected)
    },
  )

  it('rescores history when either personal goal changes', () => {
    const night = stat('2026-11-10', null, ['2026-11-10', '02:00'], ['2026-11-10', '08:00'])
    const history = (goals = {}) => buildHistory([night], [], TZ, night.date, night.date, goals)[0]
    expect(history().sleepStars).toBe(1)
    expect(history({ bedtime_goal: '02:00', sleep_goal_minutes: 360 }).sleepStars).toBe(6)
    expect(history({ bedtime_goal: '21:00', sleep_goal_minutes: 600 }).total).toBe(-1)
  })

  it('does not penalize missing duration', () => {
    expect(scoreSleep(stat('2026-11-10', null, ['2026-11-09', '23:00']), TZ)?.durationStars).toBe(0)
  })

  it('defaults older profiles and validates goal writes', () => {
    expect(sleepGoals({})).toEqual({ bedtime: '23:00', minutes: 480 })
    expect(() => validateSleepGoals({ bedtime_goal: '24:00' })).toThrow()
    for (const minutes of [0, -1, 961, NaN, 480.5])
      expect(() => validateSleepGoals({ sleep_goal_minutes: minutes })).toThrow()
    expect(() => validateSleepGoals({ bedtime_goal: '00:30', sleep_goal_minutes: 450 })).not.toThrow()
  })
  it.each([
    [hm(21, 30), 3],
    [hm(23, 0), 3],
    [hm(23, 1), 2],
    [hm(0, 0), 2],
    [hm(0, 30), 1],
    [hm(1, 0), 1],
    [hm(1, 1), 0],
    [hm(4, 0), 0],
  ])('asleep at %s min → %s★', (m, stars) => expect(bedtimeStars(m)).toBe(stars))

  it.each([
    [hm(22), 3], [hm(22, 1), 2], [hm(23), 2], [hm(23, 1), 1],
    [hm(0), 1], [hm(0, 1), 0], [hm(1), 0], [hm(2), 0], [hm(6), 0],
    [hm(9, 59), 0], [hm(10), 0], [hm(11), 0], [hm(15, 59), 0],
  ])('a 22:00 goal decreases hourly and stays at zero: %s min → %s★', (minutes, stars) => {
    expect(bedtimeStars(minutes, '22:00')).toBe(stars)
  })

  it('starts a new sleep day six hours before any personal goal', () => {
    expect(bedtimeStars(hm(16), '22:00')).toBe(3)
    expect(bedtimeStars(hm(21), '22:00')).toBe(3)
    expect(bedtimeStars(hm(13), '01:00')).toBe(0)
    expect(bedtimeStars(hm(3), '15:00')).toBe(0)
    expect(bedtimeStars(hm(8, 59), '15:00')).toBe(0)
    expect(bedtimeStars(hm(9), '15:00')).toBe(3)
  })

  it('keeps the next morning at zero in scored history', () => {
    const night = stat('2026-11-10', null, ['2026-11-10', '10:00'], ['2026-11-10', '18:00'])
    const [day] = buildHistory([night], [], TZ, night.date, night.date, { bedtime_goal: '22:00' })
    expect(day.sleep).toMatchObject({ bedtimeStars: 0, durationStars: 3, stars: 3 })
  })

  it('scores duration against the default eight-hour goal', () => {
    const s = scoreSleep(stat('2026-11-10', null, ['2026-11-09', '22:45'], ['2026-11-10', '06:45']), TZ)!
    expect(s.minutes).toBe(480)
    expect(s.stars).toBe(6)
    const short = scoreSleep(stat('2026-11-10', null, ['2026-11-10', '00:30'], ['2026-11-10', '06:00']), TZ)!
    expect(short.stars).toBe(1)
  })

  it('no sleep data scores null (shown as "no data")', () => {
    expect(scoreSleep(stat('2026-11-10', 9000), TZ)).toBeNull()
  })
})

describe('streaks', () => {
  const days = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']
  it('today in progress does not break the streak', () => {
    const stats = [stat(days[0], 3000), stat(days[1], 11000), stat(days[2], 12000), stat(days[3], 10500), stat(days[4], 2000)]
    const h = buildHistory(stats, [], TZ, days[0], days[4])
    expect(currentStreak(h, qualifiesSteps)).toBe(3)
    expect(longestStreak(h, qualifiesSteps)).toBe(3)
  })
  it('a missed past day breaks it', () => {
    const stats = [stat(days[0], 11000), stat(days[2], 12000), stat(days[3], 4000), stat(days[4], 10000)]
    const h = buildHistory(stats, [], TZ, days[0], days[4])
    expect(currentStreak(h, qualifiesSteps)).toBe(1)
  })
  it('sleep streak counts nights with ≥2★', () => {
    const stats = days.map((d) => stat(d, null, [addDays(d, -1), '23:30'], [d, '07:00']))
    const h = buildHistory(stats, [], TZ, days[0], days[4])
    expect(currentStreak(h, qualifiesSleep)).toBe(5)
  })
})

describe('badges', () => {
  it('Early Bird needs 7 nights in a row asleep by 23:00', () => {
    const start = '2026-11-01'
    const dates = Array.from({ length: 8 }, (_, i) => addDays(start, i))
    const stats = dates.map((d) => stat(d, null, [addDays(d, -1), '22:40'], [d, '06:40']))
    const h = buildHistory(stats, [], TZ, start, dates[7])
    const early = BADGES.find((b) => b.id === 'early-bird')!
    expect(early.earned(h)).toBe(dates[6])
    expect(early.earned(h.slice(0, 6))).toBeNull()
  })
  it('10K Club unlocks on the first 10k day', () => {
    const h = buildHistory([stat('2026-11-01', 9000), stat('2026-11-02', 10001)], [], TZ, '2026-11-01', '2026-11-02')
    expect(BADGES.find((b) => b.id === '10k-club')!.earned(h)).toBe('2026-11-02')
  })
})

describe('leaderboard', () => {
  const profile = (id: string): Profile => ({
    id,
    username: id,
    avatar_color: '#000',
    avatar_url: null,
    cover_color: null,
    cover_url: null,
    timezone: TZ,
    created_at: '',
  })
  const today = '2026-11-14'
  it('ranks each member using their own goals and distinguishes zero from missing data', () => {
    const night = stat(today, null, [today, '03:00'], [today, '08:00'])
    const rows = buildLeaderboard([
      { profile: profile('a'), stats: [night], workouts: [] },
      { profile: { ...profile('b'), bedtime_goal: '03:00', sleep_goal_minutes: 300 }, stats: [night], workouts: [] },
      { profile: profile('c'), stats: [], workouts: [] },
    ], 'sleep', periodRange('today', today), today)
    expect(rows.map((r) => [r.profile.id, r.sleepStars, r.rank])).toEqual([
      ['b', 6, 1], ['a', 0, 2], ['c', 0, null],
    ])
  })
  it('ranks by steps with shared ranks and puts members without data last', () => {
    const rows = buildLeaderboard(
      [
        { profile: profile('a'), stats: [{ ...stat(today, 5000), user_id: 'a' }], workouts: [] },
        { profile: profile('b'), stats: [{ ...stat(today, 9000), user_id: 'b' }], workouts: [] },
        { profile: profile('c'), stats: [{ ...stat(today, 5000), user_id: 'c' }], workouts: [] },
        { profile: profile('d'), stats: [], workouts: [] },
      ],
      'steps',
      periodRange('today', today),
      today,
    )
    expect(rows.map((r) => [r.profile.id, r.rank])).toEqual([
      ['b', 1],
      ['a', 2],
      ['c', 2],
      ['d', null],
    ])
  })
  it('does not score future days of the week', () => {
    const rows = buildLeaderboard(
      [{ profile: profile('a'), stats: [{ ...stat(today, 12000), user_id: 'a' }], workouts: [] }],
      'overall',
      periodRange('week', today),
      today,
    )
    expect(rows[0].nights).toBe(6) // Mon 9 → Sat 14
  })
})

describe('overtakes', () => {
  it('reports users who moved above me', () => {
    expect(findOvertakes({ me: 1, a: 2, b: 3 }, { a: 1, me: 2, b: 3 }, 'me')).toEqual(['a'])
    expect(findOvertakes({ me: 2, a: 1 }, { a: 1, me: 2 }, 'me')).toEqual([])
    expect(findOvertakes({ me: 1, a: null }, { a: 1, me: 2 }, 'me')).toEqual(['a'])
  })
})

describe('compareHistories', () => {
  it('counts completed days won, win streaks and best values', () => {
    const today = '2026-11-19'
    const from = '2026-11-14'
    const a = buildHistory(
      [stat('2026-11-14', 5000), stat('2026-11-15', 9000), stat('2026-11-16', 9000), stat('2026-11-18', 12000), stat(today, 100)],
      [], TZ, from, today,
    )
    const b = buildHistory(
      [stat('2026-11-14', 6000), stat('2026-11-15', 1000), stat('2026-11-16', 9000), stat('2026-11-17', 300), stat(today, 99_999)],
      [], TZ, from, today,
    )
    const c = compareHistories(a, b, today)
    // 14 b, 15 a, 16 tie, 17 b (a has no data), 18 a; today never counts.
    expect(c.winners.map((w) => w.winner)).toEqual(['b', 'a', null, 'b', 'a'])
    expect([c.a.daysWon, c.b.daysWon]).toEqual([2, 2])
    expect([c.a.longestWinStreak, c.b.longestWinStreak]).toEqual([1, 1])
    expect(c.a.stepsToday).toBe(100)
    expect(c.a.stepsYesterday).toBe(12000)
    expect(c.b.stepsYesterday).toBeNull()
    expect(c.a.bestDay).toBe(12000)
    // Week of Mon 16th: 9000 + 12000 + 100 beats 5000 + 9000 of the week before.
    expect(c.a.bestWeek).toBe(21100)
    expect(c.a.avgSleep7).toBeNull()
  })
})
