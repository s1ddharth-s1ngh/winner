import { useEffect, useRef, useState } from 'react'
import { repo } from '../data/repo'
import type { ApiToken } from '../domain/types'
import { todayIn } from '../lib/dates'
import { appleShortcutRunUrl, consumeAppleHealthReturn, isStandalone, readAutoSync, receiptSince, saveAutoSync } from './appleHealthSetup'

export type HealthDevice = 'iphone' | 'android' | 'manual'
export interface HealthPreferences {
  device: HealthDevice
  morning: string
  evening: string
  automationConfirmed: boolean
}
export const defaultHealthPreferences: HealthPreferences = {
  device: 'manual', morning: '09:00', evening: '21:00', automationConfirmed: false,
}
export const validSyncTimes = (a: string, b: string) =>
  /^([01]\d|2[0-3]):[0-5]\d$/.test(a) && /^([01]\d|2[0-3]):[0-5]\d$/.test(b) && a !== b

export function readHealthPreferences(userId: string, fallback: HealthDevice): HealthPreferences {
  try {
    const value = JSON.parse(localStorage.getItem(`wfl:health:preferences:${userId}`) ?? 'null')
    if (value && ['iphone', 'android', 'manual'].includes(value.device) && validSyncTimes(value.morning, value.evening)) {
      return { device: value.device, morning: value.morning, evening: value.evening, automationConfirmed: value.automationConfirmed === true }
    }
  } catch { /* Unavailable storage or old preferences: show setup. */ }
  return { ...defaultHealthPreferences, device: fallback }
}

export function saveHealthPreferences(userId: string, value: HealthPreferences) {
  if (!validSyncTimes(value.morning, value.evening)) throw new Error('Choose two different valid times.')
  localStorage.setItem(`wfl:health:preferences:${userId}`, JSON.stringify(value))
}

export const latestAppleSync = (tokens: ApiToken[]) =>
  tokens.reduce<string | null>((last, token) => token.last_used_at && (!last || token.last_used_at > last) ? token.last_used_at : last, null)

export function hasNewAppleSync(before: ApiToken[], after: ApiToken[]): boolean {
  return before.some((old) => {
    const receipt = after.find((token) => token.id === old.id)?.last_used_at
    return receipt && Date.parse(receipt) > (old.last_used_at ? Date.parse(old.last_used_at) : 0)
  })
}

/**
 * A receipt only proves a request arrived. The server never overwrites hand-entered
 * values, so a "synced" check mark would hide that nothing changed for those fields.
 */
export async function manualKept(): Promise<boolean> {
  const user = await repo.getUser()
  const profile = user && await repo.getProfile(user.id)
  if (!user || !profile) return false
  const today = todayIn(profile.timezone)
  const [row] = await repo.listStats([user.id], today, today)
  return [row?.steps_source, row?.flights_source, row?.sleep_source].includes('manual')
}

/** Window event that makes every live view reload (see supabaseRepo.subscribe). */
export const DATA_CHANGED = 'wfl:data-changed'

/** A manual run owns the feedback for a while: the automatic watcher stays quiet. */
let manualRunAt = 0

export type AutoSyncPhase = 'idle' | 'syncing' | 'done' | 'late'
const POLL_MS = 2_500
const TIMEOUT_MS = 45_000
const DONE_MS = 1_800
const AFTER_MANUAL_MS = 2 * 60_000

/**
 * Every time Winner comes to the front, wait for the iPhone automation to deliver a
 * receipt. The page cannot start Shortcuts silently: iOS runs it (Personal Automation,
 * "Winner is opened", Run Immediately) and this only observes the server receipt.
 */
export function useAppleAutoSync(userId: string, available: boolean) {
  const [phase, setPhase] = useState<AutoSyncPhase>('idle')
  const [testing, setTesting] = useState(false)
  const [kept, setKept] = useState(false)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (!available) return
    const watch = () => {
      const mode = readAutoSync(userId)
      if (!mode || document.visibilityState !== 'visible' || Date.now() - manualRunAt < AFTER_MANUAL_MS) return
      stop.current?.()
      const openedAt = Date.now()
      let checking = false
      let timer: ReturnType<typeof setTimeout> | undefined
      const end = (next: AutoSyncPhase) => {
        stop.current?.()
        setPhase(next)
        if (next === 'done') {
          saveAutoSync(userId, 'on')
          stop.current = () => { clearTimeout(timer); stop.current = null }
          timer = setTimeout(() => { stop.current = null; setPhase('idle') }, DONE_MS)
        }
      }
      const check = async () => {
        if (checking) return
        checking = true
        try {
          const tokens = await repo.listTokens()
          if (stop.current !== cancel) return
          if (!tokens.length) end('idle')
          else if (receiptSince(tokens, openedAt)) {
            const hand = await manualKept().catch(() => false)
            if (stop.current === cancel) { setKept(hand); end('done') }
          }
        } catch { /* Offline for a moment: keep waiting until the timeout. */ }
        finally { checking = false }
      }
      const poll = setInterval(() => void check(), POLL_MS)
      const cancel = () => { clearInterval(poll); clearTimeout(timer); stop.current = null }
      stop.current = cancel
      timer = setTimeout(() => end('late'), TIMEOUT_MS)
      setTesting(mode === 'testing')
      setPhase('syncing')
      void check()
    }
    const onVisible = () => { if (document.visibilityState === 'visible') watch() }
    watch()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onVisible)
      stop.current?.()
    }
  }, [userId, available])
  return { phase, testing, kept, dismiss: () => { stop.current?.(); setPhase('idle') } }
}

/** Account JSON handed to the shortcut as input. */
export const appleRunUrl = (token: string, timezone: string) => appleShortcutRunUrl(window.location.href, {
  version: 1,
  endpoint: `${import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '')}/functions/v1/ingest-health`,
  token, timezone,
}, !isStandalone())

/**
 * Every manual sync hands Shortcuts a fresh key as input: on the owner's iPhone a run with input always worked,
 * while the shortcut could never read its saved file back (releases 5-8). The browser keeps no secret, so a new
 * key is made each time; only the last Apple Health key that delivered data is kept, for the status.
 */
export async function prepareAppleSync(timezone: string): Promise<{ before: ApiToken[]; url: string }> {
  const apple = (await repo.listTokens()).filter((token) => token.label === 'Apple Health')
  const keep = apple.filter((token) => token.last_used_at).sort((a, b) => b.last_used_at!.localeCompare(a.last_used_at!))[0]
  for (const token of apple) if (token.id !== keep?.id) await repo.revokeToken(token.id)
  const { token, connection } = await repo.createAppleHealthConnection()
  try { return { before: keep ? [keep, connection] : [connection], url: appleRunUrl(token, timezone) } }
  catch (error) { await repo.revokeToken(connection.id); throw error }
}

/** Its own label, so Sync now (which prunes 'Apple Health' keys) never revokes the key pasted into the shortcut. */
export const APPLE_AUTOMATION_LABEL = 'Apple Health automatic'

/** Personal shortcut file with this key inside, signed by the apple-shortcut function. Opened in Safari. */
export const personalShortcutUrl = (key: string) =>
  `${import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '')}/functions/v1/apple-shortcut/Winner%20for%20Life%20sync.shortcut?key=${key}`

/** One key per account for automations: a new one replaces the old, which stops the old shortcut. */
export async function createAutomationKey(): Promise<string> {
  for (const token of await repo.listTokens()) if (token.label === APPLE_AUTOMATION_LABEL) await repo.revokeToken(token.id)
  return repo.createToken(APPLE_AUTOMATION_LABEL)
}

/** A return from Shortcuts is not proof of a sync: confirm a server receipt. */
export function useAppleShortcut(onResult: (message: string, failed: boolean) => void) {
  const [busy, setBusy] = useState(false)
  const stop = useRef<(() => void) | null>(null)
  const callback = useRef(onResult)
  useEffect(() => { callback.current = onResult })
  useEffect(() => () => stop.current?.(), [])

  const run = (before: ApiToken[], url = appleShortcutRunUrl(window.location.href, undefined, !isStandalone())) => {
    if (stop.current || !before.length) return
    manualRunAt = Date.now()
    setBusy(true)
    let visibleSince = Date.now()
    let checking = false
    let active = true
    const finish = (message: string, failed: boolean) => {
      stop.current?.()
      setBusy(false)
      callback.current(message, failed)
    }
    const check = async () => {
      if (!active || checking || document.visibilityState !== 'visible') return
      checking = true
      try {
        const after = await repo.listTokens()
        if (!active) return
        if (hasNewAppleSync(before, after)) {
          // The return to Winner usually comes before the upload lands, and Realtime sleeps in the background.
          window.dispatchEvent(new Event(DATA_CHANGED))
          const hand = await manualKept().catch(() => false)
          if (!active) return
          return finish(hand ? 'Apple Health data received. Your hand-entered values for today were kept.' : 'Apple Health data received', false)
        }
        if (Date.now() - visibleSince > 90_000) finish('No data received yet. Try again with your iPhone unlocked and allow the permissions in Shortcuts.', true)
      } catch {
        if (active) finish('Could not verify the sync. Check your connection and try again.', true)
      } finally { checking = false }
    }
    const timer = setInterval(() => void check(), 3000)
    const visible = () => {
      if (document.visibilityState !== 'visible') return
      // Give permissions/network time to finish when returning after a long time away.
      visibleSince = Date.now()
      const result = consumeAppleHealthReturn()
      if (result === 'cancelled') return finish('Setup paused. You can try again when you’re ready.', true)
      if (result === 'error') return finish('The shortcut could not finish. Try again and allow its permissions.', true)
      void check()
    }
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('pageshow', visible)
    stop.current = () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('pageshow', visible)
      stop.current = null
    }
    try { window.location.href = url }
    catch { finish('Could not open Shortcuts. Tap again to retry.', true) }
  }
  const cancel = () => { stop.current?.(); setBusy(false) }
  return { busy, run, cancel }
}
