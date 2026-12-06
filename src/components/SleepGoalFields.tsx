import { Field } from './ui'
import { SLEEP_SCORING } from '../config/scoring'

export function SleepGoalFields({ bedtime, hours, onBedtime, onHours }: {
  bedtime: string
  hours: string
  onBedtime: (value: string) => void
  onHours: (value: string) => void
}) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-3 font-bold">Your sleep goals</legend>
      <Field label="Bedtime goal" type="time" required value={bedtime} onChange={(e) => onBedtime(e.target.value)} />
      <Field label="Sleep duration goal (hours)" type="number" required min="0.25" max="16" step="0.25" value={hours} onChange={(e) => onHours(e.target.value)} />
      <p className="text-[13px] text-muted">
        Earn {SLEEP_SCORING.bedtimeMax}★ by your bedtime goal and {SLEEP_SCORING.durationMax}★ at your duration goal.
        Each hour late, including partial hours, costs 1★, down to zero bedtime stars.
        Bedtimes up to {SLEEP_SCORING.bedtimeDayLeadMinutes / 60} hours early earn full bedtime stars.
        Each hour above or below your duration goal costs 1★ too, including partial hours. Duration scores can go below zero.
      </p>
    </fieldset>
  )
}
