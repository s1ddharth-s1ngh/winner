/** Day by day the higher count wins: the phone's counter and Health Connect (watch, Garmin) each miss steps the other saw. */
export function higherByDate(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): Map<string, number> {
  const out = new Map(a)
  for (const [date, value] of b) out.set(date, Math.max(value, out.get(date) ?? 0))
  return out
}

/**
 * Only ever raise a day's synced count, like the server does for the background upload. Steps do not go down within a
 * day, and a reinstalled phone restarts its own counter low: that must not overwrite what Garmin or an earlier sync wrote.
 */
export function shouldWriteSynced(prev: number | null, next: number): boolean {
  return prev == null || next > prev
}
