import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { App as NativeApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { repo } from '../data/repo'
import { STUDY_TYPE } from '../config/scoring'
import { changeFocus, elapsedFocus, parseFocus, startFocus, type FocusMode, type FocusSession } from '../domain/focus'
import { requestFocusNotifications, syncFocusNotifications } from '../native/focusNotifications'
import { useSession } from './session'

function useFocusState() {
  const { user, profile } = useSession()
  const key = `wfl:focus:v1:${user.id}`
  const notificationKey = `${key}:notifications`
  const [session, setSession] = useState<FocusSession | null>(() => parseFocus(localStorage.getItem(key)))
  const [now, setNow] = useState(() => Date.now())
  const [notifications, setNotifications] = useState(() => localStorage.getItem(notificationKey) === 'true')
  const [error, setError] = useState<string | null>(null)
  const [notificationError, setNotificationError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)

  const commit = useCallback((next: FocusSession | null) => {
    // Write first: if storage is full, keep the current recoverable session.
    if (next) localStorage.setItem(key, JSON.stringify(next))
    else localStorage.removeItem(key)
    setSession(next)
    setNow(Date.now())
  }, [key])

  useEffect(() => {
    const tick = () => {
      const time = Date.now()
      setNow(time)
      const current = parseFocus(localStorage.getItem(key))
      if (current?.status === 'running' && elapsedFocus(current, time) >= current.targetMs) {
        try { commit(changeFocus(current, 'finish', time)) }
        catch { setError('Your session has finished, but this device could not store it. Please keep this page open.') }
      }
    }
    const storage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) { setSession(parseFocus(localStorage.getItem(key))); tick() }
      if (event.key === notificationKey || event.key === null) setNotifications(localStorage.getItem(notificationKey) === 'true')
    }
    const timer = window.setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('storage', storage)
    const listener = Capacitor.isNativePlatform() ? NativeApp.addListener('appStateChange', tick) : null
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('storage', storage)
      void listener?.then((handle) => handle.remove())
    }
  }, [key, notificationKey, commit])

  useEffect(() => {
    let active = true
    void syncFocusNotifications(session, notifications).catch(() => {
      if (active) setNotificationError('The phone notification could not be updated. Your study session is still safe here.')
    })
    return () => { active = false }
  }, [session, notifications])

  useEffect(() => () => { void syncFocusNotifications(null, false).catch(() => {}) }, [])

  function start(mode: FocusMode, minutes: number, subject: string) {
    setError(null)
    try {
      const existing = parseFocus(localStorage.getItem(key))
      if (existing) { setSession(existing); return }
      commit(startFocus(mode, minutes, subject, profile.timezone, Date.now()))
    } catch (err) { setError((err as Error).message) }
  }

  function change(action: 'pause' | 'resume' | 'finish') {
    if (saving.current) return
    setError(null)
    try {
      const current = parseFocus(localStorage.getItem(key))
      if (current) commit(changeFocus(current, action, Date.now()))
      else setSession(null)
    } catch (err) { setError((err as Error).message) }
  }

  async function save(): Promise<boolean> {
    if (saving.current) return false
    const current = parseFocus(localStorage.getItem(key))
    if (!current || current.status !== 'finished') return false
    const minutes = Math.floor(current.elapsedMs / 60_000)
    if (minutes < 1) { setError('Study for at least one full minute to save a session.'); return false }
    saving.current = true
    setBusy(true)
    setError(null)
    try {
      await repo.addWorkout({ id: current.id, date: current.date, type: STUDY_TYPE, duration_min: minutes,
        note: `${current.mode === 'timer' ? 'Focus timer' : 'Focus stopwatch'}${current.subject ? ` · ${current.subject}` : ''}` })
      if (parseFocus(localStorage.getItem(key))?.id === current.id) commit(null)
      else setSession(parseFocus(localStorage.getItem(key)))
      return true
    } catch (err) { setError(`Could not save yet. Your session is kept on this device. ${(err as Error).message}`); return false }
    finally { saving.current = false; setBusy(false) }
  }

  function discard() {
    if (saving.current) return
    try { commit(null); setError(null) } catch (err) { setError((err as Error).message) }
  }

  async function toggleNotifications() {
    setNotificationError(null)
    try {
      const enabled = notifications ? false : await requestFocusNotifications()
      if (!enabled && !notifications) setNotificationError('Notifications are off. You can enable them in your device settings; studying works either way.')
      localStorage.setItem(notificationKey, String(enabled))
      setNotifications(enabled)
    } catch { setNotificationError('Notifications are not available right now. You can keep studying here.') }
  }

  return { session, now, start, change, save, discard, error, busy, notifications, notificationError, toggleNotifications }
}

const FocusContext = createContext<ReturnType<typeof useFocusState> | null>(null)
export function FocusProvider({ children }: { children: ReactNode }) {
  const value = useFocusState()
  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>
}
export function useFocus() {
  const value = useContext(FocusContext)
  if (!value) throw new Error('useFocus requires FocusProvider')
  return value
}
