import { useEffect, useRef, useState } from 'react'
import { repo } from '../data/repo'
import type { ApiToken } from '../domain/types'
import { appleShortcutRunUrl, consumeAppleHealthReturn } from './appleHealthSetup'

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

/** A return from Shortcuts is not proof of a sync: confirm a server receipt. */
export function useAppleShortcut(onResult: (message: string, failed: boolean) => void) {
  const [busy, setBusy] = useState(false)
  const stop = useRef<(() => void) | null>(null)
  const callback = useRef(onResult)
  useEffect(() => { callback.current = onResult })
  useEffect(() => () => stop.current?.(), [])

  const run = (before: ApiToken[], url = appleShortcutRunUrl(window.location.href)) => {
    if (stop.current || !before.length) return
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
        if (hasNewAppleSync(before, after)) return finish('Apple Health data received', false)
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
