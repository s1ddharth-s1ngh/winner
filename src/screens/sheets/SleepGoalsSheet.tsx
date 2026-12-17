import { useState, type FormEvent } from 'react'
import { useSession } from '../../app/session'
import { Button, Sheet } from '../../components/ui'
import { useToast } from '../../components/toast'
import { SleepGoalFields } from '../../components/SleepGoalFields'
import { repo } from '../../data/repo'
import { sleepGoals, validateSleepGoals } from '../../domain/sleepGoals'

/** Edit the sleep goals from the Sleep card, same fields as Settings. */
export default function SleepGoalsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Sleep goals">
      <GoalsForm onDone={onClose} />
    </Sheet>
  )
}

// Mounted only while the sheet is open, so the fields restart from the saved goals each time.
function GoalsForm({ onDone }: { onDone: () => void }) {
  const { profile, refresh } = useSession()
  const toast = useToast()
  const goals = sleepGoals(profile)
  const [bedtime, setBedtime] = useState(goals.bedtime)
  const [hours, setHours] = useState(String(goals.minutes / 60))
  const [busy, setBusy] = useState(false)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const input = { bedtime_goal: bedtime, sleep_goal_minutes: Math.round(Number(hours) * 60) }
      validateSleepGoals(input)
      await repo.saveProfile(input)
      await refresh()
      toast('Sleep goals saved')
      onDone()
    } catch (err) {
      toast((err as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save}>
      <SleepGoalFields bedtime={bedtime} hours={hours} onBedtime={setBedtime} onHours={setHours} />
      <p className="mt-3 text-xs text-muted">Changing goals recalculates your past sleep scores, badges and rankings.</p>
      <Button type="submit" loading={busy} className="mt-5 w-full">
        Save goals
      </Button>
    </form>
  )
}
