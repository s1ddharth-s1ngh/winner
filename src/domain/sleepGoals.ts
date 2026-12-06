import { GOALS, LIMITS } from '../config/scoring'
import type { Profile } from './types'

export type SleepGoalInput = Pick<Profile, 'bedtime_goal' | 'sleep_goal_minutes'>

export function validateSleepGoals(input: SleepGoalInput) {
  if (input.bedtime_goal !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.bedtime_goal))
    throw new Error('Choose a valid bedtime.')
  if (input.sleep_goal_minutes !== undefined && (!Number.isInteger(input.sleep_goal_minutes) || input.sleep_goal_minutes < 1 || input.sleep_goal_minutes > LIMITS.maxSleepMinutes))
    throw new Error('Choose a sleep goal between 1 minute and 16 hours.')
}

/** Older profiles use the defaults until their owner chooses goals. */
export function sleepGoals(profile: SleepGoalInput = {}) {
  return { bedtime: profile.bedtime_goal ?? GOALS.bedtime, minutes: profile.sleep_goal_minutes ?? GOALS.sleepMinutes }
}
