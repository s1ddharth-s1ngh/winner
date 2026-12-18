// Text size of the Android app, apart from the phone's font size (native plugin `TextSize`).
import { registerPlugin } from '@capacitor/core'
import { useSyncExternalStore } from 'react'

export interface TextSizeState {
  /** The phone's own font size, in percent. */
  system: number
  /** What the app uses now. */
  percent: number
  /** The user picked a size for the app instead of following the phone. */
  custom: boolean
}

interface TextSizePlugin {
  get(): Promise<TextSizeState>
  /** 0 goes back to the phone's setting. */
  set(options: { percent: number }): Promise<TextSizeState>
}

export const TextSize = registerPlugin<TextSizePlugin>('TextSize')

export const TEXT_SIZES = [70, 80, 90, 100, 110, 120, 130, 150, 170, 200]

/** The next size up or down the list from `percent` (stays at the ends). */
export function stepTextSize(percent: number, direction: 1 | -1): number {
  const next = direction > 0 ? TEXT_SIZES.find((s) => s > percent) : [...TEXT_SIZES].reverse().find((s) => s < percent)
  return next ?? (direction > 0 ? TEXT_SIZES.at(-1)! : TEXT_SIZES[0])
}

/** How much bigger than normal the text is right now (1 = the usual 16 px). Re-read when the window changes. */
const rootScale = () => Math.round((parseFloat(getComputedStyle(document.documentElement).fontSize) / 16) * 100) / 100
export const useTextScale = () =>
  useSyncExternalStore(
    (notify) => (addEventListener('resize', notify), () => removeEventListener('resize', notify)),
    rootScale,
    () => 1,
  )
