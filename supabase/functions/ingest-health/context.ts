import { dateIn } from './validate.ts'

const addDay = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10)

/** UTC boundaries of the profile's calendar day, including daylight-saving changes. */
function midnight(date: string, timezone: string): number {
  const guess = Date.parse(`${date}T00:00:00Z`)
  const format = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  const offset = (ms: number) => {
    const p = Object.fromEntries(format.formatToParts(new Date(ms)).map((part) => [part.type, part.value]))
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms
  }
  return guess - offset(guess - offset(guess))
}

/** Only sync boundaries; this endpoint never returns health data or marks a sync successful. */
export function syncContext(timezone: string, now = new Date()) {
  const today = dateIn(now, timezone)
  return {
    ok: true,
    // 2: accepts `source: 'health_connect'` (the Android app checks this before it uploads in the background).
    version: 2,
    // Include the beginning of yesterday's longest accepted overnight session.
    since: new Date(midnight(addDay(today, -1), timezone) - 16 * 3600000).toISOString(),
    days: [-1, 0].map((offset) => {
      const date = addDay(today, offset)
      return {
        date,
        start: midnight(date, timezone) / 1000,
        end: Math.min(midnight(addDay(date, 1), timezone), now.getTime()) / 1000,
      }
    }),
  }
}
