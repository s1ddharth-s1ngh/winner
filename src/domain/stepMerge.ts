import type { Source } from './types'

/** Day by day the higher count wins: the phone's counter and Health Connect (watch, Garmin) each miss steps the other saw. */
export function higherByDate(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): Map<string, number> {
  const out = new Map(a)
  for (const [date, value] of b) out.set(date, Math.max(value, out.get(date) ?? 0))
  return out
}

/** Skip an unchanged value, and never replace a higher count written by another source (Garmin) with a lower one from this phone. */
export function shouldWriteSynced(prev: { value: number | null; source: Source | null | undefined }, next: number): boolean {
  if (prev.value === next) return false
  return !(prev.value != null && prev.source != null && prev.source !== 'health_connect' && prev.value > next)
}
