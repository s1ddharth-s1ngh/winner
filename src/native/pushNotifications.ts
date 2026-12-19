// Phone notifications for chat messages.
//   - While the app is alive (open or in the background): shown by the app itself (src/app/chat.tsx).
//   - With the app closed: sent by the server (supabase/functions/chat-push) to the devices saved here.
//     iPhone Home Screen app and browsers use Web Push; the Android app uses Firebase Cloud Messaging.
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { PushNotifications } from '@capacitor/push-notifications'
import { repo } from '../data/repo'

const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined
// Set only in an Android build that includes android/app/google-services.json: without it, register() crashes the app.
const ANDROID_FCM = import.meta.env.VITE_ANDROID_PUSH === 'true'
const DEVICE_KEY = 'wfl:push-device'
export const CHAT_CHANNEL = 'chat'

const android = () => Capacitor.getPlatform() === 'android'

/** Phone notifications can be turned on here (at least while the app is alive). */
export const notificationsSupported = () => android() || ('Notification' in window && 'serviceWorker' in navigator)

/** Messages can also arrive with the app closed. */
export function closedAppPush(): boolean {
  if (repo.kind !== 'supabase') return false
  if (android()) return ANDROID_FCM
  return !!VAPID && 'PushManager' in window && 'serviceWorker' in navigator
}

/** This device gets the server's pushes, so the app must not show its own copy. */
export const pushRegistered = () => closedAppPush() && !!localStorage.getItem(DEVICE_KEY)

const fromBase64Url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

async function webDevice() {
  const reg = await navigator.serviceWorker.ready
  const options = { userVisibleOnly: true, applicationServerKey: fromBase64Url(VAPID!) }
  let sub = await reg.pushManager.getSubscription()
  try {
    sub ??= await reg.pushManager.subscribe(options)
  } catch {
    // Subscribed earlier with another server key: start over.
    await sub?.unsubscribe()
    sub = await reg.pushManager.subscribe(options)
  }
  const { keys } = sub.toJSON()
  return { kind: 'web' as const, endpoint: sub.endpoint, p256dh: keys?.p256dh ?? null, auth: keys?.auth ?? null }
}

async function androidDevice() {
  await PushNotifications.createChannel({ id: CHAT_CHANNEL, name: 'Messages', description: 'New chat messages', importance: 4 })
  let handles: Promise<{ remove(): Promise<void> }>[] = []
  const token = await new Promise<string>((resolve, reject) => {
    handles = [
      PushNotifications.addListener('registration', (t) => resolve(t.value)),
      PushNotifications.addListener('registrationError', (e) => reject(new Error(e.error))),
    ]
    void PushNotifications.register()
    setTimeout(() => reject(new Error('No answer from Firebase.')), 20_000)
  }).finally(() => handles.forEach((h) => void h.then((x) => x.remove())))
  return { kind: 'fcm' as const, endpoint: token, p256dh: null, auth: null }
}

async function saveDevice() {
  const device = android() ? await androidDevice() : await webDevice()
  await repo.savePushDevice(device)
  localStorage.setItem(DEVICE_KEY, device.endpoint)
}

/**
 * Asks for permission and, where possible, registers this device for closed-app pushes.
 * Call it straight from a tap: iPhone only shows the permission prompt during a user gesture.
 * Returns false when permission is refused; throws when only the closed-app part failed.
 */
export async function enableNotifications(): Promise<boolean> {
  if (android()) {
    const perm = ANDROID_FCM ? await PushNotifications.requestPermissions() : await LocalNotifications.requestPermissions()
    if (('receive' in perm ? perm.receive : perm.display) !== 'granted') return false
    await LocalNotifications.createChannel({ id: CHAT_CHANNEL, name: 'Messages', description: 'New chat messages', importance: 4 })
  } else if ((await Notification.requestPermission()) !== 'granted') return false
  if (closedAppPush()) await saveDevice()
  return true
}

export async function disableNotifications() {
  const endpoint = localStorage.getItem(DEVICE_KEY)
  localStorage.removeItem(DEVICE_KEY)
  if (endpoint) await repo.removePushDevice(endpoint).catch(() => {})
  if (!android() && 'serviceWorker' in navigator) await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription().then((s) => s?.unsubscribe())
}

/** On start: keeps this device registered for the signed-in account (tokens rotate, accounts change). */
export async function refreshPushDevice() {
  if (!closedAppPush()) return
  const granted = android() ? (await PushNotifications.checkPermissions()).receive === 'granted' : Notification.permission === 'granted'
  if (granted) await saveDevice()
}
