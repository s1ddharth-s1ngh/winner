import {
  BEDTIME_DAY_START,
  GOALS,
  FLIGHT_TIERS,
  SLEEP_SCORING,
  STEP_TIERS,
  STREAKS,
  STUDY_BONUS,
  STUDY_TYPE,
  WORKOUT_BONUS,
} from '../config/scoring'
import { eachDay, minutesOfDayIn, type ISODate } from '../lib/dates'
import { sleepGoals, type SleepGoalInput } from './sleepGoals'
import type { DailyStat, Profile, Workout } from './types'

export interface SleepScore {
  /** Local minutes since midnight when the user fell asleep. */
  bedtime: number
  /** Local minutes since midnight when the user woke up (null if unknown). */
  wake: number | null
  minutes: number
  bedtimeStars: number
  durationStars: number
  stars: number
}

export interface DayScore {
  date: ISODate
  steps: number | null
  stepsStars: number
  flights: number | null
  flightsStars: number
  /** null = no sleep data for the night that ended on this date. */
  sleep: SleepScore | null
  sleepStars: number
  napMinutes: number
  /** Overnight sleep plus naps; null when neither has been logged. */
  totalSleepMinutes: number | null
  workouts: number
  workoutMinutes: number
  workoutStars: number
  studySessions: number
  studyMinutes: number
  studyStars: number
  total: number
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

const DAY_START = toMinutes(BEDTIME_DAY_START)

/** Position of a bedtime on the evening-first clock (0 = BEDTIME_DAY_START). Lower = earlier. */
export const bedtimeRank = (minutesOfDay: number) => (minutesOfDay - DAY_START + 1440) % 1440
export const fromBedtimeRank = (rank: number) => (Math.round(rank) + DAY_START) % 1440

function tierStars(value: number | null, tiers: readonly { min: number; stars: number }[]): number {
  if (value == null) return 0
  let stars = 0
  for (const tier of tiers) if (value >= tier.min) stars = tier.stars
  return stars
}

/** Personal goals that change how a day is scored. */
export type ScoringGoals = SleepGoalInput & Pick<Profile, 'step_goal'>
/** Steps for the full 4★. */
export const stepGoal = (goals: ScoringGoals = {}) => goals.step_goal ?? GOALS.dailySteps
/** The step tiers, scaled to the personal goal. */
export const stepTiers = (goals: ScoringGoals = {}) =>
  STEP_TIERS.map((t) => ({ ...t, min: Math.round((t.min * stepGoal(goals)) / GOALS.dailySteps) }))
export const stepStars = (steps: number | null, goals: ScoringGoals = {}) => tierStars(steps, stepTiers(goals))
export const flightStars = (flights: number | null) => tierStars(flights, FLIGHT_TIERS)
export const isStudy = (session: Pick<Workout, 'type'>) => session.type === STUDY_TYPE
const hourlyStars = (minutes: number, bonus: { minutesPerStar: number; maxDailyMinutes: number }) => Number.isFinite(minutes)
  ? Math.floor(Math.min(bonus.maxDailyMinutes, Math.max(0, minutes)) / bonus.minutesPerStar)
  : 0
export const studyStars = (minutes: number) => hourlyStars(minutes, STUDY_BONUS)
export const hobbyStars = (minutes: number) => hourlyStars(minutes, WORKOUT_BONUS)

/** Compare within the goal's sleep day, without turning a late morning into an early bedtime. */
export function bedtimeStars(minutesOfDay: number, target: string = GOALS.bedtime): number {
  const lead = SLEEP_SCORING.bedtimeDayLeadMinutes
  const late = ((minutesOfDay - toMinutes(target) + lead + 1440) % 1440) - lead
  return Math.max(0, SLEEP_SCORING.bedtimeMax - Math.ceil(Math.max(0, late) / SLEEP_SCORING.penaltyMinutes))
}

export function durationStars(minutes: number, target: number = GOALS.sleepMinutes): number {
  return SLEEP_SCORING.durationMax - Math.ceil(Math.abs(minutes - target) / SLEEP_SCORING.penaltyMinutes)
}

export function sleepMinutesOf(stat: Pick<DailyStat, 'sleep_start' | 'sleep_end' | 'sleep_minutes'>): number | null {
  if (stat.sleep_minutes != null) return stat.sleep_minutes
  if (stat.sleep_start && stat.sleep_end)
    return Math.round((new Date(stat.sleep_end).getTime() - new Date(stat.sleep_start).getTime()) / 60_000)
  return null
}

export function scoreSleep(stat: DailyStat | undefined, tz: string, goals: SleepGoalInput = {}): SleepScore | null {
  if (!stat?.sleep_start) return null
  const bedtime = minutesOfDayIn(stat.sleep_start, tz)
  const minutes = sleepMinutesOf(stat) ?? 0
  const target = sleepGoals(goals)
  const bStars = bedtimeStars(bedtime, target.bedtime)
  const duration = sleepMinutesOf(stat) == null ? 0 : durationStars(minutes, target.minutes)
  return {
    bedtime,
    wake: stat.sleep_end ? minutesOfDayIn(stat.sleep_end, tz) : null,
    minutes,
    bedtimeStars: bStars,
    durationStars: duration,
    stars: bStars + duration,
  }
}

export function scoreDay(date: ISODate, stat: DailyStat | undefined, workouts: Workout[], tz: string, goals: ScoringGoals = {}): DayScore {
  const steps = stat?.steps ?? null
  const stepsStars = stepStars(steps, goals)
  const flights = stat?.flights ?? null
  const flightsStars = flightStars(flights)
  const sleep = scoreSleep(stat, tz, goals)
  const sleepStars = sleep?.stars ?? 0
  const dayWorkouts = workouts.filter((w) => w.date === date && !isStudy(w))
  const studies = workouts.filter((w) => w.date === date && isStudy(w))
  const studyMinutes = studies.reduce((s, w) => s + w.duration_min, 0)
  const studyBonus = studyStars(studyMinutes)
  const workoutMinutes = dayWorkouts.reduce((s, w) => s + w.duration_min, 0)
  const workoutStars = hobbyStars(workoutMinutes)
  return {
    date,
    steps,
    stepsStars,
    flights,
    flightsStars,
    sleep,
    sleepStars,
    napMinutes: stat?.nap_minutes ?? 0,
    totalSleepMinutes: sleep || stat?.nap_minutes ? (sleep?.minutes ?? 0) + (stat?.nap_minutes ?? 0) : null,
    workouts: dayWorkouts.length,
    workoutMinutes,
    workoutStars,
    studySessions: studies.length,
    studyMinutes,
    studyStars: studyBonus,
    total: stepsStars + flightsStars + sleepStars + workoutStars + studyBonus,
  }
}

/** Contiguous, ascending day scores for one user between two dates (inclusive). */
export function buildHistory(
  stats: DailyStat[],
  workouts: Workout[],
  tz: string,
  from: ISODate,
  to: ISODate,
  goals: ScoringGoals = {},
): DayScore[] {
  const byDate = new Map(stats.map((s) => [s.date, s]))
  return eachDay(from, to).map((d) => scoreDay(d, byDate.get(d), workouts, tz, goals))
}

export const qualifiesSteps = (d: DayScore) => d.stepsStars >= STREAKS.stepsMinStars
export const qualifiesFlights = (d: DayScore) => d.flightsStars >= STREAKS.flightsMinStars
export const qualifiesSleep =(d: DayScore) => d.sleepStars >= STREAKS.sleepMinStars

/**
 * Current streak ending today. Today still in progress does not break it:
 * if today does not qualify (yet), counting starts from yesterday.
 */
export function currentStreak(history: DayScore[], qualifies: (d: DayScore) => boolean): number {
  let i = history.length - 1
  if (i >= 0 && !qualifies(history[i])) i--
  let n = 0
  while (i >= 0 && qualifies(history[i])) {
    n++
    i--
  }
  return n
}

export function longestStreak(history: DayScore[], qualifies: (d: DayScore) => boolean): number {
  let best = 0
  let run = 0
  for (const d of history) {
    run = qualifies(d) ? run + 1 : 0
    best = Math.max(best, run)
  }
  return best
}

/** Date on which a run of `n` consecutive qualifying days was first completed, or null. */
export function firstRunDate(history: DayScore[], qualifies: (d: DayScore) => boolean, n: number): ISODate | null {
  let run = 0
  for (const d of history) {
    run = qualifies(d) ? run + 1 : 0
    if (run >= n) return d.date
  }
  return null
}
