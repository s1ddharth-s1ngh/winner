import { Capacitor, registerPlugin } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { elapsedFocus, focusClock, type FocusSession } from '../domain/focus'

const LIVE_ID = 74101
const END_ID = 74102
const TAG = 'winner-study'
const StudyNotification = registerPlugin<{
  show(options: { when: number; countdown: boolean; paused: boolean; body: string; timeout: number }): Promise<void>
  clear(): Promise<void>
}>('StudyNotification')

export function focusNotificationSupport(): 'android' | 'web' | 'unavailable' {
  if (Capacitor.getPlatform() === 'android') return 'android'
  return 'Notification' in window && 'serviceWorker' in navigator && window.isSecureContext ? 'web' : 'unavailable'
}

export async function requestFocusNotifications(): Promise<boolean> {
  if (Capacitor.getPlatform() === 'android') return (await LocalNotifications.requestPermissions()).display === 'granted'
  if (focusNotificationSupport() === 'unavailable') return false
  // Must happen in the button's user gesture, before any other async work.
  return (await Notification.requestPermission()) === 'granted'
}

async function clearNotifications(keepCompletion = false) {
  if (Capacitor.getPlatform() === 'android') {
    if (!keepCompletion) await LocalNotifications.cancel({ notifications: [{ id: END_ID }, { id: LIVE_ID }] })
    const delivered = await LocalNotifications.getDeliveredNotifications()
    const own = delivered.notifications.filter((notification) => notification.id === LIVE_ID)
    if (own.length) await LocalNotifications.removeDeliveredNotifications({ notifications: own })
    await StudyNotification.clear()
  } else if ('serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.getRegistration()
    const notifications = await registration?.getNotifications({ tag: TAG })
    notifications?.forEach((notification) => notification.close())
  }
}

// Serialize pause/resume/end so a late async start cannot recreate a stale alert.
let queue: Promise<void> = Promise.resolve()
export function syncFocusNotifications(s: FocusSession | null, enabled: boolean): Promise<void> {
  const task = queue.catch(() => {}).then(async () => {
    const completed = !!s && s.status === 'finished' && s.elapsedMs >= s.targetMs
    await clearNotifications(enabled && completed)
    if (!enabled || !s) return
    if (s.status === 'finished') {
      if (completed && Capacitor.getPlatform() === 'web' && 'Notification' in window && Notification.permission === 'granted') {
        const key = `wfl:focus:notified:${s.id}`
        if (localStorage.getItem(key)) return
        const registration = await navigator.serviceWorker.getRegistration()
        if (registration) {
          await registration.showNotification('A little brighter. You did it! ✨', {
            body: 'Your study session is complete. Open Winner to save your minutes.', tag: TAG,
            icon: `${import.meta.env.BASE_URL}pwa-192x192.png`,
          })
          localStorage.setItem(key, 'true')
        }
      }
      return
    }
    const now = Date.now()
    const elapsed = elapsedFocus(s, now)
    const remaining = s.targetMs - elapsed
    if (remaining <= 0) return
    const paused = s.status === 'paused'
    const title = paused ? 'Your little star is resting' : 'You’re studying. Your star is growing.'
    const body = paused ? 'Take a breath. Your progress is safe.' : 'One quiet moment at a time. You’re doing something good for yourself.'
    if (Capacitor.getPlatform() === 'android') {
      if ((await LocalNotifications.checkPermissions()).display !== 'granted') return
      await LocalNotifications.createChannel({ id: 'study-finished', name: 'Study completed', importance: 4 })
      await StudyNotification.show({ when: s.mode === 'timer' ? now + remaining : now - elapsed,
        countdown: s.mode === 'timer', paused, body: paused ? `${focusClock(elapsed)} studied · ${body}` : body,
        timeout: paused ? 0 : remaining })
      if (!paused) await LocalNotifications.schedule({ notifications: [{ id: END_ID,
        title: s.mode === 'timer' ? 'A little brighter. You did it! ✨' : 'Time to rest your star ✨',
        body: 'Your study session is complete. Open Winner to save your minutes.',
        channelId: 'study-finished', smallIcon: 'ic_study_star',
        schedule: { at: new Date(now + remaining), allowWhileIdle: true } }] })
    } else if ('Notification' in window && Notification.permission === 'granted') {
      const registration = await navigator.serviceWorker.getRegistration()
      if (!registration) throw new Error('Notifications will be available after the app finishes installing. Try again.')
      await registration.showNotification(title, { body, tag: TAG, silent: true,
        icon: `${import.meta.env.BASE_URL}pwa-192x192.png` })
    }
  })
  queue = task
  return task
}
