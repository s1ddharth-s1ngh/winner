import { useSession } from '../../app/session'
import { sleepGoals } from '../../domain/sleepGoals'
import { bedtimeStars, stepTiers } from '../../domain/scoring'
import { clock } from '../../lib/dates'
import { duration } from '../../lib/format'
import type { ReactNode } from 'react'
import { FLIGHT_TIERS, SLEEP_SCORING, STREAKS, STUDY_BONUS, WORKOUT_BONUS } from '../../config/scoring'
import { Sheet, Stars, rise } from '../../components/ui'
import { formatNumber } from '../../lib/format'

/** Generated from config/scoring.ts so it always matches the real rules. */
export default function ScoringSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile } = useSession()
  const goals = sleepGoals(profile)
  const tiers = stepTiers(profile)
  const [goalHour, goalMinute] = goals.bedtime.split(':').map(Number)
  const goalMinutes = goalHour * 60 + goalMinute

  return (
    <Sheet open={open} onClose={onClose} title="How scoring works">
      <Section i={0} title="Steps per day">
        {tiers.map((t) => (
          <Line key={t.min} label={`${formatNumber(t.min)}+ steps`} stars={t.stars} max={4} />
        ))}
        <p className="pt-2 text-[13px] text-muted">Some members have a personal step goal: their stars follow that goal.</p>
      </Section>
      <Section i={1} title="Flights of stairs per day">
        {FLIGHT_TIERS.map((t) => (
          <Line key={t.min} label={`${t.min}+ flights`} stars={t.stars} max={4} />
        ))}
      </Section>
      <Section i={2} title="Your sleep goals">
        <Line label={`By your goal: ${goals.bedtime}`} stars={SLEEP_SCORING.bedtimeMax} max={SLEEP_SCORING.bedtimeMax} />
        {Array.from({ length: SLEEP_SCORING.bedtimeMax + 1 }, (_, i) => {
          const lateMinutes = (i + 1) * SLEEP_SCORING.penaltyMinutes
          const bedtime = (goalMinutes + lateMinutes) % 1440
          return <Line key={i} label={`${clock(bedtime)} (${duration(lateMinutes)} late)`} stars={bedtimeStars(bedtime, goals.bedtime)} max={SLEEP_SCORING.bedtimeMax} />
        })}
        <Line label={`Duration goal: ${duration(goals.minutes)}`} stars={SLEEP_SCORING.durationMax} max={SLEEP_SCORING.durationMax} />
        <p className="pt-2 text-[13px] text-muted">
          Lose 1★ per hour late, including partial hours, down to zero bedtime stars.
          Each sleep day begins {SLEEP_SCORING.bedtimeDayLeadMinutes / 60} hours before your goal; bedtimes within that early window earn full marks.
          For duration, lose 1★ per hour above or below your goal, including partial hours.
          Duration scores can go below zero. Each person uses their own goals, set during setup or in Settings.
          Changing goals recalculates past scores. The night counts for the day you wake up.
          No sleep data = 0★, shown as "no data".
        </p>
      </Section>
      <Section i={3} title="Workouts & hobbies">
        <p className="text-[13px] text-muted">
          <b className="text-ink">+1★ per {WORKOUT_BONUS.minutesPerStar} minutes</b> of any workout or hobby each day.
          5 hours of gym = 5★; 5 hours of gym plus 5 hours of meditation = 10★. All sessions of the day add up
          before scoring; partial hours do not carry into the next day. Stars are capped at {WORKOUT_BONUS.maxDailyMinutes / WORKOUT_BONUS.minutesPerStar} per day.
        </p>
      </Section>
      <Section i={4} title="Study">
        <p className="text-[13px] text-muted">
          <b className="text-ink">+1★ per {STUDY_BONUS.minutesPerStar} minutes</b> studied each day.
          Sessions on the same day add up before scoring. Partial hours count toward your study time,
          but do not carry into the next day's stars. Study earns its own bonus, separate from hobbies.
          Stars are capped at {STUDY_BONUS.maxDailyMinutes / STUDY_BONUS.minutesPerStar} per day.
        </p>
      </Section>
      <Section i={5} title="Streaks">
        <p className="text-[13px] text-muted">
          Steps streak: days in a row with at least {STREAKS.stepsMinStars}★ of steps ({formatNumber(tiers[STREAKS.stepsMinStars - 1].min)}+). Sleep streak: nights in a row with at least {STREAKS.sleepMinStars}★ of sleep.
          Today never breaks a streak while it is still in progress.
        </p>
      </Section>
      <p className="mt-4 text-center text-xs text-muted">Overall ranking = steps + stairs + sleep + hobby + study stars.</p>
    </Sheet>
  )
}

function Section({ i, title, children }: { i: number; title: string; children: ReactNode }) {
  return (
    <section className="surface-card mt-3 animate-rise rounded-[26px] p-4" style={rise(i)}>
      <h3 className="mb-2 flex items-center gap-2.5 font-bold">
        {title}
      </h3>
      <div className="divide-y divide-line">{children}</div>
    </section>
  )
}

function Line({ label, stars, max }: { label: string; stars: number; max: number }) {
  return (
    <div className="flex items-center justify-between py-2 text-sm">
      <span className="font-medium text-ink-2 tabular">{label}</span>
      <Stars value={stars} max={max} />
    </div>
  )
}
