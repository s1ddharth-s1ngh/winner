// The phone's own step counter (native plugin `StepCounter`, android/.../StepCounterPlugin.java).
// It counts all day, also with the app closed; the app only collects the daily totals.
import { registerPlugin } from '@capacitor/core'

export type StepPermission = 'granted' | 'prompt' | 'denied'

export interface StepCounterState {
  /** The phone has a step counter sensor. */
  available: boolean
  permission: StepPermission
  /** Steps counted by this app per local day ('YYYY-MM-DD'). */
  days: Record<string, number>
}

interface StepCounterPlugin {
  status(): Promise<StepCounterState>
  requestPermission(): Promise<StepCounterState>
  /** Takes a reading now and keeps the 15-minute background job running. */
  sync(options: { timezone: string }): Promise<StepCounterState>
  openSettings(): Promise<void>
}

export const StepCounter = registerPlugin<StepCounterPlugin>('StepCounter')

/** What a phone without the plugin, the sensor or the permission reports. */
export const noStepCounter: StepCounterState = { available: false, permission: 'denied', days: {} }
