import { GURUDWARA } from '../config/scoring'
import type { ISODate } from '../lib/dates'
import type { Workout } from './types'

export type Slot = 'Morning' | 'Evening'

/** Questions still to ask today, in order. A yes is also in today's hobby logs, so it counts on every device. */
export function dueSlots(minutesOfDay: number, today: ISODate, workouts: Workout[], answered: Slot[]): Slot[] {
  const slots: [Slot, number][] = [['Morning', GURUDWARA.morningHour], ['Evening', GURUDWARA.eveningHour]]
  return slots
    .filter(([slot, hour]) =>
      minutesOfDay >= hour * 60 &&
      !answered.includes(slot) &&
      !workouts.some((w) => w.date === today && w.type === GURUDWARA.type && w.note === slot))
    .map(([slot]) => slot)
}
