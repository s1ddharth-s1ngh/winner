import { beforeEach, describe, expect, it, vi } from 'vitest'
import { changeFocus, startFocus } from '../domain/focus'

const mocks = vi.hoisted(() => ({
  platform: 'android', permission: 'granted',
  show: vi.fn(async () => {}), clear: vi.fn(async () => {}),
  cancel: vi.fn(async () => {}), schedule: vi.fn(async () => {}),
  request: vi.fn(async () => ({ display: 'denied' })),
  webShow: vi.fn(async () => {}),
}))
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => mocks.platform },
  registerPlugin: () => ({ show: mocks.show, clear: mocks.clear }),
}))
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: {
  cancel: mocks.cancel, schedule: mocks.schedule, requestPermissions: mocks.request,
  checkPermissions: async () => ({ display: mocks.permission }),
  createChannel: async () => {}, getDeliveredNotifications: async () => ({ notifications: [] }),
  removeDeliveredNotifications: async () => {},
} }))
import { requestFocusNotifications, syncFocusNotifications } from './focusNotifications'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.platform = 'android'
  mocks.permission = 'granted'
  const storage = new Map<string, string>()
  vi.stubGlobal('window', { Notification: {}, isSecureContext: true })
  vi.stubGlobal('Notification', { permission: 'granted' })
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) })
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ getNotifications: async () => [], showNotification: mocks.webShow }) } })
})

describe('study notifications', () => {
  it('asks for permission only from the explicit opt-in action', async () => {
    mocks.permission = 'denied'
    await syncFocusNotifications(startFocus('timer', 25, '', 'UTC', Date.now()), true)
    expect(mocks.request).not.toHaveBeenCalled()
    expect(mocks.schedule).not.toHaveBeenCalled()
    expect(await requestFocusNotifications()).toBe(false)
    expect(mocks.request).toHaveBeenCalledOnce()
  })
  it('uses an OS chronometer and cancels the pending alert when paused', async () => {
    const time = Date.now()
    const s = startFocus('stopwatch', 60, '', 'UTC', time)
    await syncFocusNotifications(s, true)
    expect(mocks.show).toHaveBeenNthCalledWith(1, expect.objectContaining({ countdown: false, paused: false, when: time }))
    await syncFocusNotifications(changeFocus(s, 'pause', time + 60_000), true)
    expect(mocks.cancel).toHaveBeenCalledTimes(2)
    expect(mocks.schedule).toHaveBeenCalledOnce()
    expect(mocks.show).toHaveBeenNthCalledWith(2, expect.objectContaining({ paused: true }))
  })
  it('retains the scheduled completion alert when the timer expires', async () => {
    const time = Date.now()
    await syncFocusNotifications(changeFocus(startFocus('timer', 1, '', 'UTC', time), 'finish', time + 60_000), true)
    expect(mocks.cancel).not.toHaveBeenCalled()
    expect(mocks.clear).toHaveBeenCalledOnce()
  })
  it('ends notifications when disabled, without scheduling anything new', async () => {
    await syncFocusNotifications(startFocus('timer', 25, '', 'UTC', Date.now()), false)
    expect(mocks.cancel).toHaveBeenCalledOnce()
    expect(mocks.show).not.toHaveBeenCalled()
  })
  it('delivers web completion at most once when reloading a finished session', async () => {
    mocks.platform = 'web'
    const time = Date.now()
    const s = changeFocus(startFocus('timer', 1, '', 'UTC', time), 'finish', time + 60_000)
    await syncFocusNotifications(s, true)
    await syncFocusNotifications(s, true)
    expect(mocks.webShow).toHaveBeenCalledOnce()
    expect(mocks.schedule).not.toHaveBeenCalled()
  })
})
