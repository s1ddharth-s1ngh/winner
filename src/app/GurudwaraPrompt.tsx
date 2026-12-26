import { useEffect, useState } from 'react'
import { Button, Sheet } from '../components/ui'
import { useToast } from '../components/toast'
import { GURUDWARA } from '../config/scoring'
import { repo } from '../data/repo'
import { dueSlots, type Slot } from '../domain/gurudwara'
import { minutesOfDayIn } from '../lib/dates'
import { useMyData, useToday } from './hooks'
import { useSession } from './session'

/** Asks special users, morning and evening, if they went to the Gurudwara. A yes is logged as a hobby. */
export default function GurudwaraPrompt({ blocked }: { blocked: boolean }) {
  const { user, profile } = useSession()
  const today = useToday() // re-renders every minute, so the evening question also appears with the app open
  const toast = useToast()
  const { data } = useMyData(today, today)
  // shortcut: a "no" is remembered on this device only, move it to the database if she uses more than one.
  const key = (slot: Slot) => `wfl:gurudwara:${user.id}:${today}:${slot}`
  const [closed, setClosed] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Closed without an answer: ask again the next time the app comes to the front.
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && setClosed([])
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  const answered = (['Morning', 'Evening'] as const).filter((s) => localStorage.getItem(key(s)))
  const due = data && !blocked
    ? dueSlots(minutesOfDayIn(new Date(), profile.timezone), today, data.workouts, answered).filter((s) => !closed.includes(key(s)))
    : []

  const close = (slot: Slot) => {
    setError(null)
    setClosed((c) => [...c, key(slot)])
  }
  const answer = (slot: Slot, value: 'yes' | 'no') => {
    localStorage.setItem(key(slot), value)
    close(slot)
  }
  const yes = async (slot: Slot) => {
    setBusy(true)
    setError(null)
    try {
      await repo.addWorkout({ date: today, type: GURUDWARA.type, duration_min: GURUDWARA.minutes, note: slot })
      toast(`${GURUDWARA.type} logged`)
      answer(slot, 'yes')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // One sheet per question, so the evening one opens as its own popup after the morning answer.
  return (['Morning', 'Evening'] as const).map((slot) => (
    <Sheet key={slot} open={due[0] === slot} onClose={() => !busy && close(slot)} title={`${slot} Gurudwara`}>
      <p className="text-[15px] text-muted">Did you go to the Gurudwara this {slot.toLowerCase()}?</p>
      {error && <p className="mt-3 text-sm font-medium text-danger">{error}</p>}
      <div className="mt-5 grid grid-cols-2 gap-3">
        <Button variant="secondary" disabled={busy} onClick={() => answer(slot, 'no')}>
          No
        </Button>
        <Button loading={busy} onClick={() => yes(slot)}>
          Yes
        </Button>
      </div>
    </Sheet>
  ))
}
