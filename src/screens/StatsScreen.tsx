import { sleepGoals } from '../domain/sleepGoals'
import { useSession } from '../app/session'
import { ChevronLeft, ChevronRight, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { useMyData, useToday } from '../app/hooks'
import { useSheets } from '../app/AppShell'
import { BarChart, MonthGrid, SleepChart } from '../components/charts'
import { AnimatedNumber, Card, EmptyState, PageHeader, SectionTitle, Segmented, Skeleton, cx, rise, type Tone } from '../components/ui'
import { GOALS } from '../config/scoring'
import { repo } from '../data/repo'
import { bedtimeRank, fromBedtimeRank, longestStreak, currentStreak, isStudy, scoreDay, qualifiesFlights, qualifiesSleep, qualifiesSteps, stepGoal, type DayScore } from '../domain/scoring'
import type { Workout } from '../domain/types'
import {
  addDays,
  addMonths,
  clock,
  endOfMonth,
  formatDay,
  formatDayShort,
  formatMonth,
  formatWeekdayShort,
  startOfMonth,
  startOfWeek,
  type ISODate,
} from '../lib/dates'
import { compact, duration, formatNumber, plural } from '../lib/format'

type Tab = 'steps' | 'stairs' | 'sleep' | 'study' | 'hobbies'
type Span = 'day' | 'week' | 'month'

const HISTORY_DAYS = 400

export default function StatsScreen() {
  const today = useToday()
  const { profile } = useSession()
  const [searchParams] = useSearchParams()
  const [tab, setTab] = useState<Tab>(searchParams.get('tab') === 'study' ? 'study' : 'steps')
  const [span, setSpan] = useState<Span>('week')
  const [offset, setOffset] = useState(0)
  const { data } = useMyData(addDays(today, -HISTORY_DAYS), today)

  const from = span === 'day' ? addDays(today, offset) : span === 'week' ? addDays(startOfWeek(today), offset * 7) : addMonths(startOfMonth(today), offset)
  const to = span === 'day' ? from : span === 'week' ? addDays(from, 6) : endOfMonth(from)
  const label = span === 'day' ? formatDay(from) : span === 'week' ? `${formatDayShort(from)} – ${formatDayShort(to)}` : formatMonth(from)
  const oldest = addDays(today, -HISTORY_DAYS)

  const days = data?.history.filter((d) => d.date >= from && d.date <= to) ?? []
  // History stops at today: pad the rest of the period so the chart always shows the full week/month.
  if (data) for (let d = addDays(days.at(-1)?.date ?? addDays(from, -1), 1); d <= to; d = addDays(d, 1)) days.push(emptyDay(d))
  const workouts = data?.workouts.filter((w) => w.date >= from && w.date <= to && w.date <= today) ?? []

  return (
    <div className="animate-fade-in">
      <PageHeader subtitle="Your progress" title="Stats" />
      <div className="px-4">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'steps', label: 'Steps' },
            { value: 'stairs', label: 'Stairs' },
            { value: 'sleep', label: 'Sleep' },
            { value: 'study', label: 'Study' },
            { value: 'hobbies', label: 'Hobbies' },
          ]}
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Segmented
            value={span}
            onChange={(s) => (setSpan(s), setOffset(0))}
            options={[
              { value: 'day', label: 'Day' },
              { value: 'week', label: 'Week' },
              { value: 'month', label: 'Month' },
            ]}
            size="sm"
            className="w-40"
          />
          <div className="ml-auto flex items-center gap-1">
            <NavButton label="Previous" disabled={from <= oldest} onClick={() => setOffset(offset - 1)}>
              <ChevronLeft className="size-4" />
            </NavButton>
            <span className="min-w-28 text-center text-[13px] font-semibold">{label}</span>
            <NavButton label="Next" disabled={offset >= 0} onClick={() => setOffset(offset + 1)}>
              <ChevronRight className="size-4" />
            </NavButton>
          </div>
        </div>

        {!data ? (
          <div className="mt-5 space-y-3">
            <Skeleton className="h-24" />
            <Skeleton className="h-64" />
          </div>
        ) : tab === 'steps' || tab === 'stairs' ? (
          <CountStats metric={METRICS[tab]} goal={tab === 'steps' ? stepGoal(profile) : GOALS.dailyFlights} days={days} all={data.history} span={span} today={today} />
        ) : tab === 'sleep' ? (
          <SleepStats days={days} all={data.history} span={span} today={today} />
        ) : tab === 'study' ? (
          <StudyStats days={days} all={data.history} workouts={workouts.filter(isStudy)} span={span} today={today} />
        ) : (
          <HobbyStats days={days} workouts={workouts.filter((w) => !isStudy(w))} span={span} today={today} />
        )}
      </div>
    </div>
  )
}

function NavButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="grid size-8 place-items-center rounded-full bg-surface-2 text-ink-2 ring-1 ring-line transition-colors hover:bg-surface-3 disabled:opacity-30">
      {children}
    </button>
  )
}

const KPI_TEXT: Record<Tone, string> = {
  muted: 'text-ink',
  steps: 'text-steps-strong',
  stairs: 'text-stairs-strong',
  sleep: 'text-sleep-strong',
  star: 'text-star-strong',
  hobby: 'text-hobby-strong',
  brand: 'text-brand',
  danger: 'text-danger',
}
/** KPI tiles: a big display number, tinted by tone. */
function Kpis({ items }: { items: { label: string; value: ReactNode; tone?: Tone }[] }) {
  return (
    <div className="mt-5 grid grid-cols-3 gap-2">
      {items.map((k, i) => {
        const tone = k.tone ?? 'muted'
        return (
          <Card key={k.label} className="animate-rise px-3 pt-3 pb-3.5" style={rise(i)}>
            <p className={cx('display truncate text-[22px]', KPI_TEXT[tone])}>{k.value}</p>
            <p className="mt-1.5 text-[10.5px] leading-tight font-semibold tracking-wide text-muted uppercase [overflow-wrap:anywhere]">{k.label}</p>
          </Card>
        )
      })}
    </div>
  )
}

const dayLabel = (d: ISODate, span: Span) => (span !== 'month' ? formatWeekdayShort(d).slice(0, 2) : String(Number(d.slice(8))))
const past = (days: DayScore[], today: ISODate) => days.filter((d) => d.date <= today)
const emptyDay = (date: ISODate): DayScore => scoreDay(date, undefined, [], 'UTC')

function Records({ items }: { items: { label: string; value: ReactNode; sub?: ReactNode }[] }) {
  return (
    <>
      <SectionTitle>Records</SectionTitle>
      <Card className="grid animate-rise grid-cols-2 divide-x divide-line" style={rise(2)}>
        {[0, 1].map((col) => (
          <div key={col} className="divide-y divide-line">
            {items.filter((_, i) => i % 2 === col).map((r) => (
              <div key={r.label} className="p-4">
                <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">{r.label}</p>
                <p className="display mt-1.5 text-xl">{r.value}</p>
                {r.sub && <p className="text-xs text-faint">{r.sub}</p>}
              </div>
            ))}
          </div>
        ))}
      </Card>
    </>
  )
}

/** Steps and stairs share one view: a daily count scored in stars. */
const METRICS = {
  steps: { value: (d: DayScore) => d.steps, stars: (d: DayScore) => d.stepsStars, tone: 'steps', unit: 'steps', qualifies: qualifiesSteps },
  stairs: { value: (d: DayScore) => d.flights, stars: (d: DayScore) => d.flightsStars, tone: 'stairs', unit: 'flights', qualifies: qualifiesFlights },
} as const
type Metric = (typeof METRICS)[keyof typeof METRICS]

function CountStats({ metric: m, goal, days, all, span, today }: { metric: Metric; goal: number; days: DayScore[]; all: DayScore[]; span: Span; today: ISODate }) {
  const done = past(days, today)
  const withData = done.filter((d) => m.value(d) != null)
  const total = withData.reduce((s, d) => s + m.value(d)!, 0)
  const best = withData.reduce<DayScore | null>((b, d) => (!b || m.value(d)! > m.value(b)! ? d : b), null)
  const goalDays = withData.filter((d) => m.value(d)! >= goal).length

  const months = new Map<string, number>()
  for (const d of all) months.set(d.date.slice(0, 7), (months.get(d.date.slice(0, 7)) ?? 0) + (m.value(d) ?? 0))
  const bestMonth = [...months].sort((a, b) => b[1] - a[1])[0]
  const bestEver = all.reduce<DayScore | null>((b, d) => (m.value(d) != null && (!b || m.value(d)! > m.value(b)!) ? d : b), null)
  const byDate = new Map(all.map((d) => [d.date, d]))

  return (
    <>
      <Kpis
        items={[
          { label: `Total ${m.unit}`, value: <AnimatedNumber value={total} format={compact} />, tone: m.tone },
          { label: 'Daily average', value: withData.length ? <AnimatedNumber value={total / withData.length} format={compact} /> : '—', tone: 'brand' },
          { label: `Days at ${compact(goal)}+`, value: `${goalDays}/${done.length}`, tone: 'star' },
        ]}
      />
      <Card className="mt-3 animate-rise p-4 pt-6" style={rise(3)}>
        <BarChart
          bars={days.map((d) => ({
            key: d.date,
            label: dayLabel(d.date, span),
            value: d.date > today ? null : m.value(d),
            tone: m.stars(d) >= 3 ? 'good' : m.stars(d) >= 1 ? 'ok' : 'low',
            active: d.date === best?.date,
          }))}
          color={m.tone}
          goal={goal}
          goalLabel={compact(goal)}
          format={compact}
        />
        {best && (
          <p className="mt-3 text-center text-xs text-muted">
            Best day: <b className="text-ink">{formatNumber(m.value(best)!)}</b> on {formatDay(best.date)}
          </p>
        )}
      </Card>

      {span === 'month' && days[0] && (
        <>
          <SectionTitle>Calendar</SectionTitle>
          <Card className="animate-rise p-3" style={rise(4)}>
            <MonthGrid
              month={days[0].date}
              today={today}
              render={(d) => {
                const s = byDate.get(d)
                const v = s && m.value(s)
                if (!s || v == null || d > today) return <span className="text-[13px] font-semibold text-line">·</span>
                const color = m.stars(s) >= 3 ? KPI_TEXT[m.tone] : m.stars(s) >= 1 ? 'text-brand' : 'text-faint'
                return <span className={cx('text-[13px] font-bold tabular', color)}>{compact(v)}</span>
              }}
            />
            <div className="mt-2 flex justify-center gap-4 text-[11px] text-muted">
              <span className="flex items-center gap-1"><i className={cx('size-2 rounded-full', m.tone === 'steps' ? 'bg-steps' : 'bg-stairs')} /> 3★+</span>
              <span className="flex items-center gap-1"><i className="size-2 rounded-full bg-brand" /> 1–2★</span>
              <span className="flex items-center gap-1"><i className="size-2 rounded-full bg-faint" /> 0★</span>
            </div>
          </Card>
        </>
      )}

      <Records
        items={[
          { label: 'Current streak', value: plural(currentStreak(all, m.qualifies), 'day') },
          { label: 'Longest streak', value: plural(longestStreak(all, m.qualifies), 'day') },
          { label: 'Best day ever', value: bestEver ? formatNumber(m.value(bestEver)!) : '—', sub: bestEver && formatDay(bestEver.date) },
          { label: 'Best month', value: bestMonth && bestMonth[1] ? compact(bestMonth[1]) : '—', sub: bestMonth && bestMonth[1] ? formatMonth(`${bestMonth[0]}-01`) : undefined },
        ]}
      />
    </>
  )
}

function SleepStats({ days, all, span, today }: { days: DayScore[]; all: DayScore[]; span: Span; today: ISODate }) {
  const { profile } = useSession()
  const goals = sleepGoals(profile)
  const done = past(days, today)
  const nights = done.filter((d) => d.sleep)
  const avgRank = nights.length ? nights.reduce((s, d) => s + bedtimeRank(d.sleep!.bedtime), 0) / nights.length : null
  const sleepDays = done.filter((d) => d.totalSleepMinutes != null)
  const avgMin = sleepDays.length ? sleepDays.reduce((s, d) => s + d.totalSleepMinutes!, 0) / sleepDays.length : null
  const early = nights.filter((d) => d.sleep!.bedtimeStars >= 3).length
  const allNights = all.filter((d) => d.sleep)
  const earliest = allNights.reduce<DayScore | null>((b, d) => (!b || bedtimeRank(d.sleep!.bedtime) < bedtimeRank(b.sleep!.bedtime) ? d : b), null)
  const allSleepDays = all.filter((d) => d.totalSleepMinutes != null)
  const longest = allSleepDays.reduce<DayScore | null>((b, d) => (!b || d.totalSleepMinutes! > b.totalSleepMinutes! ? d : b), null)
  const target = Number(goals.bedtime.slice(0, 2)) * 60 + Number(goals.bedtime.slice(3))
  const byDate = new Map(all.map((d) => [d.date, d]))

  if (allSleepDays.length === 0)
    return (
      <Card className="mt-5 animate-rise">
        <EmptyState
          title="No sleep data yet"
          text="Connect Health Connect, set up the iPhone Shortcut, or add last night by hand from the + button."
        />
      </Card>
    )

  return (
    <>
      <Kpis
        items={[
          { label: 'Avg bedtime', value: avgRank != null ? clock(fromBedtimeRank(avgRank)) : '—', tone: 'sleep' },
          { label: 'Avg total sleep', value: avgMin != null ? duration(avgMin) : '—', tone: 'brand' },
          { label: `By ${goals.bedtime}`, value: `${early}/${done.length}`, tone: 'star' },
        ]}
      />
      <Card className="mt-3 animate-rise p-4 pt-6" style={rise(3)}>
        <SleepChart
          target={target}
          nights={days.map((d) => ({
            key: d.date,
            label: dayLabel(d.date, span),
            bedtime: d.date > today ? null : (d.sleep?.bedtime ?? null),
            minutes: d.sleep?.minutes ?? null,
            stars: d.sleepStars,
          }))}
        />
        <p className="mt-3 text-center text-xs text-muted">
          {nights.length}/{done.length} nights tracked · bars run from falling asleep to waking up
        </p>
      </Card>

      {span === 'month' && days[0] && (
        <>
          <SectionTitle>Bedtimes</SectionTitle>
          <Card className="animate-rise p-3" style={rise(4)}>
            <MonthGrid
              month={days[0].date}
              today={today}
              render={(d) => {
                const s = byDate.get(d)?.sleep
                if (!s || d > today) return <span className="text-[13px] font-semibold text-line">·</span>
                const color = s.bedtimeStars >= 3 ? 'text-sleep-strong' : s.bedtimeStars >= 2 ? 'text-sleep' : s.bedtimeStars >= 1 ? 'text-star' : 'text-danger'
                return <span className={cx('text-[12px] font-bold tabular', color)}>{clock(s.bedtime)}</span>
              }}
            />
          </Card>
        </>
      )}

      <Records
        items={[
          { label: 'Current streak', value: plural(currentStreak(all, qualifiesSleep), 'night') },
          { label: 'Longest streak', value: plural(longestStreak(all, qualifiesSleep), 'night') },
          { label: 'Earliest bedtime', value: earliest ? clock(earliest.sleep!.bedtime) : '—', sub: earliest && formatDay(earliest.date) },
          { label: 'Most sleep (incl. naps)', value: longest ? duration(longest.totalSleepMinutes!) : '—', sub: longest && formatDay(longest.date) },
        ]}
      />
    </>
  )
}

function StudyStats({ days, all, workouts, span, today }: { days: DayScore[]; all: DayScore[]; workouts: Workout[]; span: Span; today: ISODate }) {
  const { openStudyLog } = useSheets()
  const done = past(days, today)
  const minutes = done.reduce((sum, d) => sum + d.studyMinutes, 0)
  const stars = done.reduce((sum, d) => sum + d.studyStars, 0)
  const activeDays = done.filter((d) => d.studySessions > 0).length
  const bestDay = all.reduce<DayScore | null>((best, d) => d.studyMinutes > (best?.studyMinutes ?? 0) ? d : best, null)
  const bestPeriod = (key: (date: ISODate) => string) => {
    const totals = new Map<string, number>()
    for (const d of all) totals.set(key(d.date), (totals.get(key(d.date)) ?? 0) + d.studyMinutes)
    return [...totals].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1])[0]
  }
  const bestWeek = bestPeriod(startOfWeek)
  const bestMonth = bestPeriod(startOfMonth)

  return (
    <>
      <Kpis items={[
        { label: 'Study time', value: duration(minutes), tone: 'brand' },
        { label: 'Sessions', value: workouts.length, tone: 'brand' },
        { label: 'Bonus stars', value: `${stars}★`, tone: 'star' },
      ]} />
      <SectionTitle action={<button type="button" onClick={openStudyLog} className="inline-flex h-9 items-center rounded-full bg-brand px-4 text-sm font-semibold text-white">+ Log study time</button>}>Study hours</SectionTitle>
      {workouts.length === 0 ? (
        <Card><EmptyState title="No study logged in this period" text="Add your study time to earn +1★ per completed hour each day." /></Card>
      ) : (
        <>
          <Card className="p-4 pt-6">
            <BarChart color="brand" bars={days.map((d) => ({ key: d.date, label: dayLabel(d.date, span), value: d.date > today ? null : d.studyMinutes, active: d.studyMinutes > 0 && d.studyMinutes === Math.max(...done.map((day) => day.studyMinutes)) }))} format={duration} />
            <p className="mt-3 text-center text-xs text-muted">{activeDays} study {activeDays === 1 ? 'day' : 'days'} · {duration(minutes / Math.max(1, done.length))} daily average</p>
          </Card>
          <SectionTitle>Study sessions</SectionTitle>
          <Card className="divide-y divide-line">
            {[...workouts].sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)).map((w) => (
              <div key={w.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{formatDay(w.date)}</p>
                  {w.note && <p className="truncate text-xs text-muted">{w.note}</p>}
                </div>
                <span className="text-sm font-bold tabular">{duration(w.duration_min)}</span>
                <button type="button" aria-label={`Delete study session on ${formatDay(w.date)}`} onClick={() => void repo.deleteWorkout(w.id)} className="p-1 text-faint hover:text-danger"><Trash2 className="size-4" /></button>
              </div>
            ))}
          </Card>
        </>
      )}
      <Records items={[
        { label: 'Best study day', value: bestDay ? duration(bestDay.studyMinutes) : '—', sub: bestDay && formatDay(bestDay.date) },
        { label: 'Best study week', value: bestWeek ? duration(bestWeek[1]) : '—', sub: bestWeek && `Week of ${formatDay(bestWeek[0])}` },
        { label: 'Best study month', value: bestMonth ? duration(bestMonth[1]) : '—', sub: bestMonth && formatMonth(bestMonth[0]) },
      ]} />
      <p className="mt-3 text-center text-xs text-muted">Records cover the last {HISTORY_DAYS} days. Study stars count toward your overall ranking.</p>
    </>
  )
}

function HobbyStats({ days, workouts, span, today }: { days: DayScore[]; workouts: Workout[]; span: Span; today: ISODate }) {
  const total = workouts.reduce((s, w) => s + w.duration_min, 0)
  const activeDays = new Set(workouts.map((w) => w.date)).size
  const byType = new Map<string, number>()
  for (const w of workouts) byType.set(w.type, (byType.get(w.type) ?? 0) + w.duration_min)
  const types = [...byType].sort((a, b) => b[1] - a[1])
  const max = types[0]?.[1] ?? 1

  return (
    <>
      <Kpis
        items={[
          { label: 'Sessions', value: <AnimatedNumber value={workouts.length} />, tone: 'hobby' },
          { label: 'Total time', value: duration(total), tone: 'brand' },
          { label: 'Active days', value: `${activeDays}/${past(days, today).length}`, tone: 'steps' },
        ]}
      />
      {workouts.length === 0 ? (
        <Card className="mt-3">
          <EmptyState title="No sessions in this period" text="Log a workout or hobby from the + button. Each hour of hobbies in a day earns +1★." />
        </Card>
      ) : (
        <>
          <Card className="mt-3 animate-rise p-4 pt-6" style={rise(3)}>
            <BarChart
              color="hobby"
              bars={days.map((d) => ({ key: d.date, label: dayLabel(d.date, span), value: d.date > today ? null : d.workoutMinutes || null }))}
              format={(v) => duration(v)}
            />
          </Card>
          <SectionTitle>By activity</SectionTitle>
          <Card className="animate-rise space-y-3 p-4" style={rise(4)}>
            {types.map(([type, minutes]) => {
              return (
                <div key={type} className="flex items-center gap-3">
                  <div className="flex-1">
                    <div className="flex justify-between text-sm">
                      <span className="font-semibold">{type}</span>
                      <span className="font-semibold tabular">{duration(minutes)}</span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2">
                      <div className="h-full rounded-full bg-hobby transition-[width] duration-700" style={{ width: `${(minutes / max) * 100}%` }} />
                    </div>
                  </div>
                </div>
              )
            })}
          </Card>
          <SectionTitle>Sessions</SectionTitle>
          <Card className="divide-y divide-line">
            {[...workouts]
              .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))
              .map((w) => {
                return (
                  <div key={w.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">
                        {w.type} <span className="font-normal text-muted">· {formatDay(w.date)}</span>
                      </p>
                      {w.note && <p className="truncate text-xs text-muted">{w.note}</p>}
                    </div>
                    <span className="text-sm font-bold tabular">{duration(w.duration_min)}</span>
                    <button type="button" aria-label="Delete session" onClick={() => void repo.deleteWorkout(w.id)} className="p-1 text-faint hover:text-danger">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                )
              })}
          </Card>
        </>
      )}
    </>
  )
}
