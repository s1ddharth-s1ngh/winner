import type { DailyStat, Source } from './types'

export type SideField = 'steps' | 'flights'

/** The two raw values behind a day's steps or flights. Records from before they were split only know the effective one. */
export function statSides(stat: DailyStat | null | undefined, field: SideField): { manual: number | null; synced: number | null } {
  if (!stat) return { manual: null, synced: null }
  const value = stat[field]
  const source = stat[`${field}_source` as const]
  return {
    manual: stat[`${field}_manual` as const] ?? (source === 'manual' ? value : null),
    synced: stat[`${field}_synced` as const] ?? (source && source !== 'manual' ? value : null),
  }
}

/** What counts is the higher of the entered and the synced value; a tie goes to the manual entry. */
export function effectiveSide(manual: number | null, synced: number | null, syncedSource: Source | null | undefined): { value: number | null; source: Source | null } {
  const value = manual == null ? synced : synced == null ? manual : Math.max(manual, synced)
  if (value == null) return { value: null, source: null }
  return { value, source: manual != null && manual >= (synced ?? 0) ? 'manual' : (syncedSource ?? 'ios_shortcut') }
}
