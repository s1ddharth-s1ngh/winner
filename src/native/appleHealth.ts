import { useEffect, useRef, useState } from 'react'
import { repo } from '../data/repo'
import type { ApiToken } from '../domain/types'
import { IOS_SHORTCUT_URL } from './health'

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
  return after.some((token) => token.last_used_at && token.last_used_at !== before.find((old) => old.id === token.id)?.last_used_at)
}

/** A return from Shortcuts is not proof of a sync: confirm a server receipt. */
export function useAppleShortcut(onResult: (message: string, failed: boolean) => void) {
  const [busy, setBusy] = useState(false)
  const stop = useRef<(() => void) | null>(null)
  const callback = useRef(onResult)
  useEffect(() => { callback.current = onResult })
  useEffect(() => () => stop.current?.(), [])

  const run = (before: ApiToken[]) => {
    if (stop.current || !before.length) return
    setBusy(true)
    const started = Date.now()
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
        if (Date.now() - started > 90_000) finish('No new sync received. Open Shortcuts to check permissions and the connection.', true)
      } catch {
        if (active) finish('Could not verify the sync. Check your connection and try again.', true)
      } finally { checking = false }
    }
    const timer = setInterval(() => void check(), 3000)
    const visible = () => void check()
    document.addEventListener('visibilitychange', visible)
    stop.current = () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visible)
      stop.current = null
    }
    window.location.href = IOS_SHORTCUT_URL
  }
  return { busy, run }
}
