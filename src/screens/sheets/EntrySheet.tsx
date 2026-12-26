import { sleepGoals } from '../../domain/sleepGoals'
import { BedDouble, Info, Sunrise, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { LIMITS, MAX_FLIGHT_STARS, MAX_SLEEP_STARS, MAX_STEP_STARS } from '../../config/scoring'
import { repo } from '../../data/repo'
import { bedtimeStars, flightStars, scoreSleep, stepStars } from '../../domain/scoring'
import { statSides } from '../../domain/sides'
import type { DailyStat } from '../../domain/types'
import { addDays, timeIn, zonedTimeToInstant, type ISODate } from '../../lib/dates'
import { duration, formatNumber } from '../../lib/format'
import { useSession } from '../../app/session'
import { useToday } from '../../app/hooks'
import { Button, Chip, Sheet, Stars, cx } from '../../components/ui'
import { useToast } from '../../components/toast'
import { DatePicker } from './DatePicker'

const SOURCE_LABEL = { health_connect: 'Android', ios_shortcut: 'Apple Health', garmin: 'Garmin', manual: 'manual entry' } as const

const isFuture = (d: Date) => d.getTime() > Date.now() + 5 * 60_000

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

/** Fell-asleep instant for a night that ended on `date` at `wake`. Bedtimes after the wake time belong to the previous day. */
function sleepInstants(date: ISODate, bed: string, wake: string, tz: string) {
  const bedDate = toMin(bed) > toMin(wake) ? addDays(date, -1) : date
  const start = zonedTimeToInstant(bedDate, bed, tz)
  const end = zonedTimeToInstant(date, wake, tz)
  return { start, end, minutes: Math.round((end.getTime() - start.getTime()) / 60_000) }
}

export default function EntrySheet({ open, onClose, onSaved, initialDate }: { open: boolean; onClose: () => void; onSaved: () => void; initialDate?: ISODate }) {
  const { user, profile } = useSession()
  const today = useToday()
  const toast = useToast()
  const tz = profile.timezone
  const [date, setDate] = useState(initialDate ?? today)
  const [existing, setExisting] = useState<DailyStat | null>(null)
  const [steps, setSteps] = useState('')
  const [flights, setFlights] = useState('')
  const [bed, setBed] = useState('')
  const [wake, setWake] = useState('')
  const [naps, setNaps] = useState('')
  const [loadedDate, setLoadedDate] = useState<ISODate | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Reset the date each time the sheet opens.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open) setDate(initialDate ?? today)
  }, [open, initialDate, today])

  // Prefill with what is already stored for that date.
  useEffect(() => {
    if (!open) return
    let alive = true
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoadedDate(null)
    repo.listStats([user.id], date, date).then(([s]) => {
      if (!alive) return
      setExisting(s ?? null)
      // Only what was entered by hand: a synced value is shown below and never turned into an entry.
      const entered = { steps: statSides(s, 'steps').manual, flights: statSides(s, 'flights').manual }
      setSteps(entered.steps != null ? String(entered.steps) : '')
      setFlights(entered.flights != null ? String(entered.flights) : '')
      setBed(s?.sleep_start ? timeIn(s.sleep_start, tz) : '')
      setWake(s?.sleep_end ? timeIn(s.sleep_end, tz) : '')
      setNaps(s?.nap_minutes ? String(s.nap_minutes) : '')
      setLoadedDate(date)
      setError(null)
    }).catch((err: Error) => { if (alive) setError(err.message) })
    return () => {
      alive = false
    }
  }, [open, date, user.id, tz])

  const stepsNum = steps === '' ? null : Number(steps)
  const flightsNum = flights === '' ? null : Number(flights)
  const napMinutes = naps === '' ? 0 : Number(naps)
  const sleep = bed && wake ? sleepInstants(date, bed, wake, tz) : null
  const sleepChanged = bed !== (existing?.sleep_start ? timeIn(existing.sleep_start, tz) : '') || wake !== (existing?.sleep_end ? timeIn(existing.sleep_end, tz) : '')
  const nightMinutes = !sleepChanged && existing?.sleep_minutes != null ? existing.sleep_minutes : (sleep?.minutes ?? 0)
  const totalSleepMinutes = nightMinutes + napMinutes
  const sleepScore = sleep
    ? scoreSleep({ sleep_start: sleep.start.toISOString(), sleep_end: sleep.end.toISOString(), sleep_minutes: nightMinutes } as DailyStat, tz, profile)
    : null

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (loadedDate !== date || busy) return
    if (!Number.isInteger(napMinutes) || napMinutes < 0 || napMinutes > LIMITS.maxSleepMinutes)
      return setError(`Nap duration must be a whole number between 0 and ${LIMITS.maxSleepMinutes} minutes.`)
    if (stepsNum != null && (!Number.isInteger(stepsNum) || stepsNum < 0 || stepsNum > LIMITS.maxSteps))
      return setError(`Steps must be a whole number between 0 and ${formatNumber(LIMITS.maxSteps)}.`)
    if (flightsNum != null && (!Number.isInteger(flightsNum) || flightsNum < 0 || flightsNum > LIMITS.maxFlights))
      return setError(`Flights must be a whole number between 0 and ${LIMITS.maxFlights}.`)
    if ((bed && !wake) || (!bed && wake)) return setError('Add both the time you fell asleep and the time you woke up.')
    if (sleep && (sleep.minutes <= 0 || sleep.minutes > LIMITS.maxSleepMinutes))
      return setError(`Sleep must be between a few minutes and ${LIMITS.maxSleepMinutes / 60} hours.`)
    if (sleep && isFuture(sleep.end)) return setError("You can't log a wake-up time in the future.")
    setBusy(true)
    try {
      await repo.saveStats({
        date,
        source: 'manual',
        ...(stepsNum !== statSides(existing, 'steps').manual && { steps: stepsNum }),
        ...(flightsNum !== statSides(existing, 'flights').manual && { flights: flightsNum }),
        ...(napMinutes !== (existing?.nap_minutes ?? 0) && { nap_minutes: napMinutes }),
        ...(sleepChanged && (sleep
          ? { sleep_start: sleep.start.toISOString(), sleep_end: sleep.end.toISOString(), sleep_minutes: sleep.minutes }
          : existing?.sleep_start && { sleep_start: null, sleep_end: null, sleep_minutes: null })),
      })
      toast('Saved')
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const syncedSteps = statSides(existing, 'steps').synced
  const syncedFlights = statSides(existing, 'flights').synced
  const syncedSleep = existing?.sleep_source && existing.sleep_source !== 'manual' ? existing.sleep_source : null
  const synced = syncedSteps != null || syncedFlights != null || syncedSleep ? (existing?.synced_source ?? syncedSleep ?? 'ios_shortcut') : null
  const syncedValues = [syncedSteps != null && `${formatNumber(syncedSteps)} steps`, syncedFlights != null && `${formatNumber(syncedFlights)} flights`].filter(Boolean).join(', ')

  return (
    <Sheet open={open} onClose={onClose} title="Steps, stairs & sleep">
      <form onSubmit={submit}>
        <DatePicker value={date} onChange={setDate} today={today} />

        {synced && (
          <p className="mt-4 flex animate-rise gap-2 rounded-[20px] bg-brand-soft px-3.5 py-3 text-[13px] text-brand">
            <Info className="mt-0.5 size-4 shrink-0" />
            <span>
              Synced from {SOURCE_LABEL[synced]}{syncedValues && `: ${syncedValues}`}. For steps and flights the higher of your entry and the synced value counts. A sleep you enter is never replaced.
            </span>
          </p>
        )}

        <section className="surface-card relative mt-5 animate-rise overflow-hidden rounded-[26px] p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-[15px] font-bold">
              Steps
            </h3>
            <Stars value={stepStars(stepsNum, profile)} max={MAX_STEP_STARS} />
          </div>
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            aria-label="Steps"
            placeholder="0"
            value={steps}
            onChange={(e) => setSteps(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className="display relative mt-3 w-full bg-transparent text-[44px] text-ink outline-none placeholder:text-surface-3"
          />
          <p className="mt-1 text-xs text-muted">Total steps for the whole day.</p>
        </section>

        <section className="surface-card relative mt-3 animate-rise overflow-hidden rounded-[26px] p-4" style={{ animationDelay: '30ms' }}>
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-[15px] font-bold">Flights of stairs</h3>
            <Stars value={flightStars(flightsNum)} max={MAX_FLIGHT_STARS} />
          </div>
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            aria-label="Flights of stairs"
            placeholder="0"
            value={flights}
            onChange={(e) => setFlights(e.target.value.replace(/\D/g, '').slice(0, 3))}
            className="display relative mt-3 w-full bg-transparent text-[44px] text-ink outline-none placeholder:text-surface-3"
          />
          <p className="mt-1 text-xs text-muted">One flight is about 3 metres (one floor) of climbing.</p>
        </section>

        <section className="surface-card relative mt-3 animate-rise overflow-hidden rounded-[26px] p-4" style={{ animationDelay: '60ms' }}>
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-[15px] font-bold">
              Last night's sleep
            </h3>
            <Stars value={sleepScore?.stars ?? 0} max={MAX_SLEEP_STARS} />
          </div>
          <div className="relative mt-4 grid grid-cols-2 gap-3">
            <TimeInput label="Fell asleep" icon={BedDouble} value={bed} onChange={setBed} stars={bed ? bedtimeStars(toMin(bed), sleepGoals(profile).bedtime) : null} />
            <TimeInput label="Woke up" icon={Sunrise} value={wake} onChange={setWake} />
          </div>
          <div className="mt-3 flex min-h-6 flex-wrap items-center gap-2 text-[13px] text-muted">
            {sleep && sleep.minutes > 0 ? (
              <>
                <span>
                  Slept <b className="text-ink">{duration(nightMinutes)}</b>
                </span>
                <Chip tone="sleep">Duration {sleepScore?.durationStars ?? 0}★ · Goal {duration(sleepGoals(profile).minutes)}</Chip>
              </>
            ) : (
              <span>The night counts for the day you wake up.</span>
            )}
            {(bed || wake) && (
              <button type="button" onClick={() => (setBed(''), setWake(''))} className="ml-auto inline-flex items-center gap-1 font-semibold text-danger">
                <Trash2 className="size-3.5" /> Clear
              </button>
            )}
          </div>
        </section>

        <section className="surface-card mt-3 rounded-[26px] p-4">
          <label htmlFor="nap-minutes" className="text-[15px] font-bold">Naps</label>
          <p id="nap-help" className="mt-1 text-xs text-muted">Total minutes napped on this date. Add up any naps you took.</p>
          <div className="mt-3 flex items-center gap-2">
            <input id="nap-minutes" type="number" min={0} max={LIMITS.maxSleepMinutes} step={1}
              aria-describedby="nap-help" inputMode="numeric" placeholder="0" value={naps}
              onChange={(e) => setNaps(e.target.value)}
              className="w-28 rounded-xl bg-surface-2 px-3 py-2 text-xl text-ink ring-1 ring-line" />
            <span className="text-sm text-muted">minutes</span>
            {naps && <button type="button" onClick={() => setNaps('')} className="ml-auto text-sm font-semibold text-danger">Clear naps</button>}
          </div>
          <p className="mt-3 text-sm text-muted">Total sleep: <b className="text-ink">{duration(totalSleepMinutes)}</b> including naps.</p>
          <p className="mt-1 text-xs text-muted">Sleep stars are based on your overnight sleep.</p>
        </section>

        {error && <p className="mt-4 rounded-[20px] bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{error}</p>}
        <Button type="submit" loading={busy} disabled={loadedDate !== date} className="mt-5 w-full">
          Save
        </Button>
      </form>
    </Sheet>
  )
}

function TimeInput({
  label,
  icon: Icon,
  value,
  onChange,
  stars,
}: {
  label: string
  icon: typeof BedDouble
  value: string
  onChange: (v: string) => void
  stars?: number | null
}) {
  return (
    <label className={cx('block rounded-[20px] bg-surface-2 p-3 ring-1 ring-line/60 transition focus-within:bg-surface')}>
      <span className="flex items-center justify-between text-xs font-semibold text-muted">
        <span className="flex items-center gap-1.5">
          <Icon className="size-3.5" /> {label}
        </span>
        {stars != null && <span className="text-star-strong">{stars}★</span>}
      </span>
      <input type="time" value={value} onChange={(e) => onChange(e.target.value)} className="display mt-1.5 w-full bg-transparent text-2xl text-ink outline-none" />
    </label>
  )
}
