import { dateIn } from '../lib/dates'

export type FocusMode = 'timer' | 'stopwatch'
export type FocusSession = {
  version: 1
  id: string
  mode: FocusMode
  date: string
  targetMs: number
  elapsedMs: number
  runningSince: number | null
  status: 'running' | 'paused' | 'finished'
  subject: string
}
export const MAX_FOCUS_MS = 24 * 60 * 60 * 1000

export function startFocus(mode: FocusMode, minutes: number, subject: string, timezone: string, now: number): FocusSession {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) throw new Error('Choose between 1 and 240 minutes.')
  return { version: 1, id: crypto.randomUUID(), mode, date: dateIn(new Date(now), timezone),
    targetMs: mode === 'timer' ? minutes * 60_000 : MAX_FOCUS_MS,
    elapsedMs: 0, runningSince: now, status: 'running', subject: subject.trim().slice(0, 200) }
}

/** Derive time from timestamps: browser suspension never loses or adds ticks. */
export function elapsedFocus(s: FocusSession, now: number): number {
  return Math.min(s.targetMs, s.elapsedMs + (s.runningSince === null ? 0 : Math.max(0, now - s.runningSince)))
}

export function changeFocus(s: FocusSession, action: 'pause' | 'resume' | 'finish', now: number): FocusSession {
  if (s.status === 'finished') return s
  const elapsedMs = elapsedFocus(s, now)
  if (action === 'finish' || elapsedMs >= s.targetMs) return { ...s, elapsedMs, status: 'finished', runningSince: null }
  if (action === 'resume' && s.status === 'paused') return { ...s, elapsedMs, status: 'running', runningSince: now }
  if (action === 'pause') return { ...s, elapsedMs, status: 'paused', runningSince: null }
  return s
}

export function parseFocus(raw: string | null): FocusSession | null {
  try {
    const s = JSON.parse(raw ?? 'null') as FocusSession | null
    if (!s || s.version !== 1 || !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(s.id) ||
      !['timer', 'stopwatch'].includes(s.mode) || !['running', 'paused', 'finished'].includes(s.status) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(s.date) || typeof s.subject !== 'string' ||
      !Number.isFinite(s.targetMs) || s.targetMs < 60_000 || s.targetMs > MAX_FOCUS_MS ||
      !Number.isFinite(s.elapsedMs) || s.elapsedMs < 0 || s.elapsedMs > s.targetMs ||
      (s.status === 'running' ? !Number.isFinite(s.runningSince) || s.runningSince === null : s.runningSince !== null)) return null
    return s
  } catch { return null }
}

export function focusClock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  return seconds >= 3600 ? `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}` : `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`
}

/** 0–1 growth of the star. A stopwatch has no end, so it is "full grown" after one hour (= one star). */
export function focusProgress(s: Pick<FocusSession, 'mode' | 'targetMs'>, elapsedMs: number): number {
  return Math.max(0, Math.min(1, elapsedMs / (s.mode === 'timer' ? s.targetMs : 3_600_000)))
}

/** Visible growth stage: 0–3 while growing, 4 when fully grown. */
export function focusStage(progress: number): number {
  return progress >= 1 ? 4 : Math.max(0, Math.floor(progress * 4))
}

export function focusMessage(progress: number): string {
  if (progress >= 1) return 'Look at you. A little brighter than before.'
  if (progress >= .75) return 'You’re so close. Let your little star shine.'
  if (progress >= .5) return 'One quiet moment at a time. You’re growing.'
  if (progress >= .25) return 'Your future self is quietly cheering you on.'
  return 'Big dreams begin with a little focus.'
}
