// Android (Capacitor) build: the phone's own step counter + Health Connect. No-ops on the web.
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { Health, type HealthSample } from '@capgo/capacitor-health'
import { useEffect } from 'react'
import { LIMITS } from '../config/scoring'
import { repo } from '../data/repo'
import { statSides } from '../domain/sides'
import { higherByDate, shouldWriteSynced } from '../domain/stepMerge'
import type { DailyStat } from '../domain/types'
import { addDays, dateIn, eachDay, todayIn, zonedTimeToInstant } from '../lib/dates'
import { noStepCounter, StepCounter } from './stepCounter'

export const isAndroidApp = () => Capacitor.getPlatform() === 'android'

/** iPhone/iPad web (iPadOS reports itself as a Mac with touch). */
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

/** Runs the Apple Health shortcut; the name must match docs/guides/ios-shortcut.md. */
export const IOS_SHORTCUT_URL = 'shortcuts://run-shortcut?name=Winner%20for%20Life%20sync'

const LAST_SYNC = 'wfl:health:lastSync'
const UPLOAD_OFF = 'wfl:android:uploadOff' // the user switched the background upload off
const UPLOAD_TRIED = 'wfl:android:uploadTried' // last attempt to switch it on
const UPLOAD_LABEL = 'wfl:android:uploadLabel' // this install's token name, so two phones never revoke each other's token
const UPLOAD_RETRY_MS = 60 * 60_000
const READ = { read: ['steps', 'flightsClimbed', 'sleep'] as ('steps' | 'flightsClimbed' | 'sleep')[] }

export const lastHealthSync = () => localStorage.getItem(LAST_SYNC)

export async function healthStatus(): Promise<'unavailable' | 'needs-permission' | 'connected'> {
  if (!isAndroidApp()) return 'unavailable'
  const { available } = await Health.isAvailable()
  if (!available) return 'unavailable'
  const s = await Health.checkAuthorization(READ)
  return s.readAuthorized.includes('steps') ? 'connected' : 'needs-permission'
}

export async function connectHealth(): Promise<boolean> {
  const s = await Health.requestAuthorization(READ)
  return s.readAuthorized.includes('steps')
}

export const openHealthSettings = () => Health.openHealthConnectSettings()

function uploadLabel(): string {
  let label = localStorage.getItem(UPLOAD_LABEL)
  if (!label) {
    label = `Android phone ${crypto.randomUUID().slice(0, 4)}`
    localStorage.setItem(UPLOAD_LABEL, label)
  }
  return label
}

const revokeUploadTokens = async () => {
  const label = uploadLabel()
  for (const t of (await repo.listTokens()).filter((x) => x.label === label)) await repo.revokeToken(t.id)
}

/**
 * Lets the phone send its steps while the app is closed: a personal token (like the iPhone Shortcut's) is handed to the
 * native job. Only switched on when the server answers with the version that understands the Android source.
 */
export async function enableBackgroundUpload(): Promise<boolean> {
  const base = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '')
  if (repo.kind !== 'supabase' || !base) return false
  localStorage.removeItem(UPLOAD_OFF)
  localStorage.setItem(UPLOAD_TRIED, String(Date.now()))
  await revokeUploadTokens() // a leftover token from an earlier attempt or install
  const token = await repo.createToken(uploadLabel())
  const ok = await StepCounter.configureUpload({ endpoint: `${base}/functions/v1/ingest-health`, token }).then((r) => r.ok, () => false)
  if (!ok) await revokeUploadTokens()
  return ok
}

export async function disableBackgroundUpload(): Promise<void> {
  localStorage.setItem(UPLOAD_OFF, '1')
  await StepCounter.clearUpload()
  await revokeUploadTokens()
}

export const backgroundUploadWanted = () => localStorage.getItem(UPLOAD_OFF) !== '1'

/** Minutes actually asleep: sum of non-awake stages when available, else the session length. */
function asleepMinutes(s: HealthSample): number {
  if (s.stages?.length) return Math.round(s.stages.filter((x) => x.stage !== 'awake' && x.stage !== 'inBed').reduce((t, x) => t + x.durationMinutes, 0))
  return Math.round(s.value)
}

/** Health Connect steps of one local day. One query per day keeps the day edges exact, also on the days the clock changes. */
async function connectSteps(date: string, tz: string, now: Date): Promise<number | null> {
  const start = zonedTimeToInstant(date, '00:00', tz)
  const end = new Date(Math.min(zonedTimeToInstant(addDays(date, 1), '00:00', tz).getTime(), now.getTime()))
  if (end <= start) return null
  const { samples } = await Health.queryAggregated({ dataType: 'steps', startDate: start.toISOString(), endDate: end.toISOString(), bucket: 'day', aggregation: 'sum' })
  // A day longer than 24 h comes back as two buckets.
  return samples.length ? Math.round(samples.reduce((t, b) => t + b.value, 0)) : null
}

async function readConnect(tz: string, fromDate: string, today: string, now: Date) {
  const start = zonedTimeToInstant(fromDate, '00:00', tz)

  // Steps use an aggregate query: Health Connect de-duplicates phone + watch.
  const steps = new Map<string, number>()
  for (const date of eachDay(fromDate, today)) {
    const value = await connectSteps(date, tz, now)
    if (value != null) steps.set(date, value)
  }

  // Health Connect cannot aggregate floors, so sum the raw records per local day.
  // shortcut: phone + watch records are not de-duplicated; upgrade if someone's flights look doubled.
  const flights = new Map<string, number>()
  const { samples: floors } = await Health.readSamples({
    dataType: 'flightsClimbed',
    startDate: start.toISOString(),
    endDate: now.toISOString(),
    limit: 1000,
  }).catch(() => ({ samples: [] as HealthSample[] })) // permission not granted: skip flights
  for (const f of floors) {
    const date = dateIn(f.startDate, tz)
    flights.set(date, (flights.get(date) ?? 0) + f.value)
  }

  // Sessions that ended in the window; the night belongs to the wake-up date.
  const { samples: sleeps } = await Health.readSamples({
    dataType: 'sleep',
    startDate: addHours(start, -18).toISOString(),
    endDate: now.toISOString(),
    limit: 200,
  }).catch(() => ({ samples: [] as HealthSample[] })) // permission not granted: skip sleep
  const nights = new Map<string, HealthSample>()
  for (const s of sleeps) {
    const date = dateIn(s.endDate, tz)
    if (date < fromDate) continue
    const prev = nights.get(date)
    // Keep the main (longest) session; naps are ignored.
    if (!prev || asleepMinutes(s) > asleepMinutes(prev)) nights.set(date, s)
  }
  return { steps, flights, nights }
}

/**
 * Collects the last `days` days from the phone's own step counter and from Health Connect and upserts them.
 * Steps: the higher of the two per day. Flights and sleep come from Health Connect.
 * A hand-entered steps/flights value is kept next to it and the higher one counts. A hand-entered sleep is never overwritten.
 */
export async function syncHealth(userId: string, tz: string, days = 3): Promise<number> {
  const today = todayIn(tz)
  const fromDate = addDays(today, -(days - 1))
  const now = new Date()

  const existing = new Map((await repo.listStats([userId], fromDate, today)).map((s) => [s.date, s]))
  const manualSleep = (d: string) => existing.get(d)?.sleep_source === 'manual'

  const phone = await StepCounter.sync({ timezone: tz }).catch(() => noStepCounter)
  const phoneCounts = phone.available && phone.permission === 'granted'
  const connect = (await healthStatus().catch(() => 'unavailable')) === 'connected'
    ? await readConnect(tz, fromDate, today, now).catch((e) => {
        if (!phoneCounts) throw e // nothing else is counting: let the caller show the error
        console.warn('Health Connect read failed', e)
        return null
      })
    : null
  if (!phoneCounts && !connect) return 0
  const lastTry = Number(localStorage.getItem(UPLOAD_TRIED) ?? 0)
  if (phoneCounts && !phone.upload && backgroundUploadWanted() && Date.now() - lastTry > UPLOAD_RETRY_MS) {
    await enableBackgroundUpload().catch((e) => console.warn('Background upload not enabled', e))
  }

  let written = 0
  const writeSide = async (field: 'steps' | 'flights', date: string, value: number, max: number) => {
    const prev = existing.get(date)
    if (date < fromDate || value > max || !shouldWriteSynced({ value: statSides(prev, field).synced, source: prev?.synced_source }, value)) return
    await repo.saveStats({ date, [field]: value, source: 'health_connect' })
    written++
  }
  for (const [date, steps] of higherByDate(new Map(Object.entries(phone.days)), connect?.steps ?? new Map())) {
    await writeSide('steps', date, steps, LIMITS.maxSteps)
  }
  for (const [date, total] of connect?.flights ?? []) await writeSide('flights', date, Math.round(total), LIMITS.maxFlights)
  for (const [date, s] of connect?.nights ?? []) {
    const minutes = asleepMinutes(s)
    if (manualSleep(date) || minutes <= 0 || minutes > LIMITS.maxSleepMinutes) continue
    const prev: DailyStat | undefined = existing.get(date)
    if (prev?.sleep_start === s.startDate && prev.sleep_minutes === minutes) continue
    await repo.saveStats({ date, sleep_start: s.startDate, sleep_end: s.endDate, sleep_minutes: minutes, source: 'health_connect' })
    written++
  }
  localStorage.setItem(LAST_SYNC, now.toISOString())
  return written
}

const addHours = (d: Date, h: number) => new Date(d.getTime() + h * 3_600_000)

const AUTO_SYNC_DAYS = 7 // a week of missed opens is filled in; "Sync now" goes back 30 days
const TICK_MS = 60_000
const MIN_INTERVAL_MS = 45_000 // below the tick, so a tick is never skipped for being a few seconds early

/** Android app only: sync on open, whenever the app comes back to the foreground, and every minute while it is open. */
export function useHealthAutoSync(userId: string, tz: string) {
  useEffect(() => {
    if (!isAndroidApp()) return
    let running = false
    const run = async () => {
      const last = lastHealthSync()
      if (running || (last && Date.now() - new Date(last).getTime() < MIN_INTERVAL_MS)) return
      running = true
      try {
        const [phone, connect] = await Promise.all([StepCounter.status().catch(() => noStepCounter), healthStatus().catch(() => 'unavailable')])
        if (phone.permission !== 'granted' && connect !== 'connected') return
        await syncHealth(userId, tz, AUTO_SYNC_DAYS).catch((e) => console.warn('Health sync failed', e))
      } finally {
        running = false
      }
    }
    void run()
    const sub = App.addListener('resume', () => void run())
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void run() }, TICK_MS)
    return () => {
      clearInterval(timer)
      void sub.then((s) => s.remove())
    }
  }, [userId, tz])
}
