// The phone's own step counter (native plugin `StepCounter`, android/.../StepCounterPlugin.java).
// It counts all day, also with the app closed; the app only collects the daily totals.
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export type StepPermission = 'granted' | 'prompt' | 'denied'

export interface StepCounterState {
  /** The phone has a step counter sensor. */
  available: boolean
  permission: StepPermission
  /** Steps counted by this app per local day ('YYYY-MM-DD'). */
  days: Record<string, number>
  /** The always-on counting service (with its notification) is wanted. */
  live: boolean
  /** The background job has a token and sends new totals to the server while the app is closed. */
  upload: boolean
  /** Raw sensor value (steps since the phone started) and when the app last got one; -1 / 0 before the first reading. */
  counter: number
  lastReadAt: number
}

interface StepCounterPlugin {
  status(): Promise<StepCounterState>
  requestPermission(): Promise<StepCounterState>
  /** Takes a reading now and keeps the 15-minute background job running. */
  sync(options: { timezone: string }): Promise<StepCounterState>
  /** Hands the background job its endpoint and token; ok is false when the server is too old or unreachable. */
  configureUpload(options: { endpoint: string; token: string }): Promise<{ ok: boolean }>
  clearUpload(): Promise<void>
  /** Turns the always-on counting service on or off. */
  setLive(options: { on: boolean }): Promise<StepCounterState>
  /** Fires on every reading of the step counter while the app is on screen. */
  addListener(event: 'steps', listener: (state: StepCounterState) => void): Promise<PluginListenerHandle>
  openSettings(): Promise<void>
}

export const StepCounter = registerPlugin<StepCounterPlugin>('StepCounter')

/** What a phone without the plugin, the sensor or the permission reports. */
export const noStepCounter: StepCounterState = { available: false, permission: 'denied', days: {}, live: false, upload: false, counter: -1, lastReadAt: 0 }
