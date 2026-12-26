// Every game number lives here. Change a value and the whole history is re-scored
// (stars are computed from raw data, never stored).

/** Stars for daily steps. Highest matching tier wins. A personal step goal scales all tiers (domain/scoring.ts stepTiers). */
export const STEP_TIERS = [
  { min: 5_000, stars: 1 },
  { min: 10_000, stars: 2 },
  { min: 15_000, stars: 3 },
  { min: 20_000, stars: 4 },
] as const

/** Stars for daily flights of stairs climbed. Highest matching tier wins. */
export const FLIGHT_TIERS = [
  { min: 20, stars: 1 },
  { min: 40, stars: 2 },
  { min: 60, stars: 3 },
  { min: 80, stars: 4 },
] as const

/** Personal sleep goals each award up to 3 stars; every started hour away costs one. Bedtime stops at zero. */
export const SLEEP_SCORING = {
  bedtimeMax: 3,
  durationMax: 3,
  penaltyMinutes: 60,
  // A sleep day starts six hours before the personal goal and lasts 24 hours.
  // Reserve the longer part of the cycle for late sleep, including the next morning.
  bedtimeDayLeadMinutes: 6 * 60,
} as const

/**
 * Bedtimes are compared on a clock that starts at this hour, so 22:30 < 23:59 < 00:30 < 01:15.
 * Used for charts and averages; scoring is relative to the personal bedtime goal.
 */
export const BEDTIME_DAY_START = '18:00'

/** All workout / hobby minutes of a day add up: +1★ per full hour, whatever the activity. */
export const WORKOUT_BONUS = { minutesPerStar: 60, maxDailyMinutes: 24 * 60 } as const

/** Study is stored as a session, but scored separately from hobbies. */
export const STUDY_TYPE = 'Study'
export const STUDY_BONUS = { minutesPerStar: 60, maxDailyMinutes: 24 * 60 } as const

/**
 * Users with `gurudwara_prompts` are asked twice a day, from these local hours, if they went to the Gurudwara.
 * A yes is logged as a hobby of `minutes`.
 */
export const GURUDWARA = { type: 'Gurudwara', morningHour: 6, eveningHour: 18, minutes: 60 } as const

/** A day / night extends a streak when it reaches these stars. */
export const STREAKS = { stepsMinStars: 2, flightsMinStars: 1, sleepMinStars: 2 } as const // 2★ of steps = 10k, as before

/** Personal targets shown in the UI (rings, chart goal lines). */
export const GOALS = { dailySteps: 20_000, dailyFlights: 80, bedtime: '23:00', sleepMinutes: 8 * 60, weeklyHobbyMinutes: 60 } as const

/** Leaderboard notifications ("X passed you"). */
export const NOTIFICATIONS = { maxPerDay: 5 } as const

/** Input validation shared by manual entry and the ingest endpoint. */
export const LIMITS = { maxSteps: 100_000, maxFlights: 500, maxSleepMinutes: 16 * 60 } as const

export const MAX_STEP_STARS = Math.max(...STEP_TIERS.map((t) => t.stars))
export const MAX_FLIGHT_STARS = Math.max(...FLIGHT_TIERS.map((t) => t.stars))
export const MAX_SLEEP_STARS = SLEEP_SCORING.bedtimeMax + SLEEP_SCORING.durationMax

/** Workout / hobby types for the log. Add or remove freely. */
export const WORKOUT_TYPES = [
  'Gym',
  'Run',
  'Walk',
  'Cycling',
  'Swim',
  'Yoga',
  'Meditation',
  'Sauna',
  'Ice bathing',
  'Ski',
  'Tennis',
  'Dance',
  'Climbing',
  'Badminton',
  'Gurudwara',
  'Other',
] as const
