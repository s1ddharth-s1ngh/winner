// Steps as you walk: the native plugin pushes every reading of the phone's step counter while the app is open.
import { useEffect, useSyncExternalStore } from 'react'
import { repo } from '../data/repo'
import { statSides } from '../domain/sides'
import { shouldWriteSynced } from '../domain/stepMerge'
import { todayIn } from '../lib/dates'
import { isAndroidApp } from './health'
import { StepCounter, type StepCounterState } from './stepCounter'

const WRITE_EVERY_MS = 2_000

/**
 * Saves a day's steps right away, then at most once every `waitMs` while readings keep coming.
 * The newest value always goes out at the end of the window. A count is only ever raised.
 */
export function createLiveSaver(opts: {
  read: (date: string) => Promise<number | null>
  save: (date: string, steps: number) => Promise<void>
  waitMs?: number
}) {
  const waitMs = opts.waitMs ?? WRITE_EVERY_MS
  let pending: { date: string; steps: number } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastRun = -Infinity
  let chain: Promise<void> = Promise.resolve()

  const flush = () => {
    timer = undefined
    const job = pending
    pending = null
    if (!job) return
    lastRun = Date.now()
    chain = chain.then(async () => {
      if (shouldWriteSynced(await opts.read(job.date), job.steps)) await opts.save(job.date, job.steps)
    }).catch((e) => console.warn('Live steps not saved', e))
  }

  return (date: string, steps: number) => {
    pending = { date, steps }
    if (timer) return
    const wait = lastRun + waitMs - Date.now()
    if (wait <= 0) flush()
    else timer = setTimeout(flush, wait)
  }
}

// What this phone has counted today, for the Today card (the saved total can be higher: another source, or a hand entry).
let phoneToday: number | null = null
const listeners = new Set<() => void>()
const setPhoneToday = (value: number | null) => {
  if (value === phoneToday) return
  phoneToday = value
  listeners.forEach((l) => l())
}

export const usePhoneToday = () =>
  useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => phoneToday)

/** Android app only: follows the step counter live and keeps today's steps saved within seconds. */
export function useLiveSteps(userId: string, tz: string) {
  useEffect(() => {
    if (!isAndroidApp()) return
    const save = createLiveSaver({
      read: async (date) => statSides((await repo.listStats([userId], date, date))[0], 'steps').synced,
      save: (date, steps) => repo.saveStats({ date, steps, source: 'health_connect' }),
    })
    const apply = (state: StepCounterState) => {
      const date = todayIn(tz)
      const steps = state.permission === 'granted' ? (state.days[date] ?? null) : null
      setPhoneToday(steps)
      if (steps) save(date, steps)
    }
    void StepCounter.status().then(apply, () => {})
    const handle = StepCounter.addListener('steps', apply)
    return () => void handle.then((h) => h.remove())
  }, [userId, tz])
}
