import { Bell, BellRing, Check, Pause, PencilLine, Play, Sparkles, Square, Timer, TimerReset, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useFocus } from '../../app/focus'
import { FocusStar } from '../../components/FocusStar'
import { Button, Segmented, Sheet, cx } from '../../components/ui'
import { useToast } from '../../components/toast'
import { elapsedFocus, focusClock, focusMessage, focusProgress, type FocusMode } from '../../domain/focus'
import { focusNotificationSupport } from '../../native/focusNotifications'

export default function StudySheet({ open, onClose, onManual }: { open: boolean; onClose(): void; onManual(): void }) {
  const focus = useFocus()
  const toast = useToast()
  const [mode, setMode] = useState<FocusMode>('timer')
  const [minutes, setMinutes] = useState(25)
  const [subject, setSubject] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [permissionBusy, setPermissionBusy] = useState(false)
  const { session, now } = focus
  const elapsed = session ? elapsedFocus(session, now) : 0
  const progress = session ? focusProgress(session, elapsed) : 0
  const finished = session?.status === 'finished'
  const paused = session?.status === 'paused'
  const shown = session ? session.mode === 'timer' && !finished ? session.targetMs - elapsed : elapsed : mode === 'timer' ? minutes * 60_000 : 0
  const support = focusNotificationSupport()
  const validTimer = Number.isInteger(minutes) && minutes >= 1 && minutes <= 240
  const close = () => { setConfirmDiscard(false); onClose() }

  return <Sheet open={open} onClose={close} title="Study">
    <div className="focus-sky relative overflow-hidden rounded-[28px] px-5 pt-5 pb-6 text-center text-white">
      <div className="relative z-10">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[10px] font-bold tracking-[.16em] text-[#e9dcfb] uppercase"><Sparkles className="size-3" /> {finished ? 'A little brighter' : paused ? 'A moment to breathe' : 'Make time to shine'}</span>
        <FocusStar progress={progress} resting={paused} idle={!session} compact={!session} />
        <p className="-mt-1 text-[11px] font-semibold tracking-[.18em] text-[#c3b5d8] uppercase">{finished ? 'Time well spent' : session ? paused ? 'Paused' : session.mode === 'timer' ? 'Time left' : 'Time studied' : mode === 'timer' ? 'Timer' : 'Stopwatch'}</p>
        <p role="timer" aria-label={finished ? 'Study time' : 'Study clock'} className="mt-1 font-mono text-[48px] leading-tight font-medium tracking-[-.06em] tabular-nums">{focusClock(shown)}</p>
        <p className="mx-auto mt-3 min-h-10 max-w-60 text-[13px] leading-relaxed text-[#e0d4eb]">{paused ? 'Rest is part of growing. Your star will wait for you.' : finished ? 'You showed up for yourself. That’s how bright things begin.' : session ? focusMessage(progress) : 'Pick how you want to study and watch your star grow.'}</p>
        {session?.subject && <p className="mt-3 truncate text-xs text-[#cbb8de]">{session.subject}</p>}
      </div>
    </div>

    {!session ? <>
      <h3 className="mt-5 mb-2 text-[13px] font-semibold text-ink-2">How do you want to study?</h3>
      <Segmented value={mode} onChange={setMode} options={[{ value: 'timer', label: <><Timer className="size-4" /> Timer</> }, { value: 'stopwatch', label: <><TimerReset className="size-4" /> Stopwatch</> }]} />
      {mode === 'timer' ? <>
        <p className="mt-2 px-1 text-xs text-muted">Counts down from the time you choose and stops by itself.</p>
        <h3 className="mt-4 mb-2 text-[13px] font-semibold text-ink-2">How long?</h3>
        <div className="grid grid-cols-4 gap-2">{[15, 25, 45, 60].map((value) => <button key={value} type="button" aria-pressed={minutes === value} onClick={() => setMinutes(value)} className={cx('rounded-2xl py-3 text-sm font-bold transition', minutes === value ? 'bg-brand text-white' : 'bg-surface-2 text-ink-2 ring-1 ring-line')}>{value}<span className="ml-1 text-[10px] font-medium">min</span></button>)}</div>
        <label className="mt-3 flex items-center justify-between gap-3 px-1 text-sm text-muted">Or type your own
          <span className="flex items-center gap-2"><input aria-label="Timer duration in minutes" type="number" inputMode="numeric" min={1} max={240} value={minutes || ''} onChange={(e) => setMinutes(Number(e.target.value))} className="w-16 rounded-xl bg-surface-2 p-2 text-center font-semibold text-ink ring-1 ring-line" /> min</span>
        </label>
        {!validTimer && <p role="alert" className="mt-2 px-1 text-xs text-danger">Choose between 1 and 240 minutes.</p>}
      </> : <p className="mt-2 px-1 text-xs text-muted">Counts up with no finish line. Press Finish when you’re done.</p>}
      <label className="mt-4 block text-[13px] font-semibold text-ink-2">What are you studying? <span className="font-normal text-muted">Optional</span>
        <input value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} placeholder="A chapter, a subject, an exam…" className="mt-2 w-full rounded-2xl bg-surface-2 px-4 py-3 text-sm font-normal text-ink ring-1 ring-line placeholder:text-faint" />
      </label>
      <Button icon={Play} className="mt-5 w-full" disabled={mode === 'timer' && !validTimer} onClick={() => { setConfirmDiscard(false); focus.start(mode, mode === 'timer' ? minutes : 60, subject) }}>{mode === 'timer' ? `Start ${minutes || ''} min timer` : 'Start stopwatch'}</Button>

      <div className="mt-5 rounded-[22px] bg-surface-2 p-4 ring-1 ring-line">
        <p className="text-sm font-bold">Already studied?</p>
        <p className="mt-0.5 text-xs text-muted">Add the time you studied without using the timer.</p>
        <Button variant="secondary" icon={PencilLine} className="mt-3 w-full bg-surface" onClick={onManual}>Log time manually</Button>
      </div>
    </> : finished ? <div className="mt-5">
      <p className="mb-3 text-center text-sm text-muted">{Math.floor(elapsed / 60_000)} full minutes ready to save · {session.date}</p>
      <Button icon={Check} className="w-full" loading={focus.busy} disabled={elapsed < 60_000} onClick={async () => { if (await focus.save()) { toast('Study saved. A little brighter ✨'); close() } }}>Save study time</Button>
      {elapsed < 60_000 && <p className="mt-2 text-center text-xs text-muted">Sessions need at least one full minute to be saved.</p>}
    </div> : <>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <Button variant="secondary" icon={paused ? Play : Pause} onClick={() => focus.change(paused ? 'resume' : 'pause')}>{paused ? 'Resume' : 'Pause'}</Button>
        <Button icon={Square} onClick={() => focus.change('finish')}>Finish</Button>
      </div>
      <p className="mt-3 text-center text-xs text-muted">Pause stops the clock for a break. Finish ends the session so you can save it. You can close this panel: your session keeps running.</p>
    </>}

    {focus.error && <p role="alert" className="mt-3 rounded-2xl bg-danger-soft p-3 text-sm text-danger">{focus.error}</p>}

    {session && <div className="mt-4">{confirmDiscard ? <div className="rounded-2xl bg-danger-soft p-3 text-center">
      <p className="text-sm text-danger">Discard this session and its unsaved minutes?</p>
      <div className="mt-2 flex justify-center gap-4"><button type="button" disabled={focus.busy} onClick={() => { focus.discard(); setConfirmDiscard(false) }} className="p-2 text-sm font-bold text-danger">Yes, discard</button><button type="button" onClick={() => setConfirmDiscard(false)} className="p-2 text-sm font-semibold">Keep it</button></div>
    </div> : <Button variant="secondary" icon={Trash2} disabled={focus.busy} onClick={() => setConfirmDiscard(true)} className="h-11 w-full text-sm text-danger">Discard session</Button>}</div>}

    <div className="mt-5 rounded-[22px] border border-line p-4">
      <div className="flex items-start gap-3"><span className="mt-1 text-brand"><Bell className="size-5" /></span><div className="min-w-0 flex-1">
        <p className="text-sm font-bold">Study notifications</p>
        <p className="mt-1 text-xs leading-relaxed text-muted">{support === 'android' ? 'Keep your study clock in your notifications. Completion alerts may arrive a little later when your phone is saving battery.' : support === 'web' ? 'Get a study message and a completion alert while Winner is active. On iPhone and the web, notifications can’t show a live clock or reliably alert you while the app is closed.' : 'Notifications aren’t available in this browser. On iPhone, add Winner to your Home Screen and open it there. Your study clock already works here.'}</p>
        {support !== 'unavailable' && <button type="button" disabled={permissionBusy} aria-pressed={focus.notifications} onClick={async () => { setPermissionBusy(true); await focus.toggleNotifications(); setPermissionBusy(false) }} className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-brand disabled:opacity-50"><BellRing className="size-3.5" /> {permissionBusy ? 'Checking…' : focus.notifications ? 'Notifications on · Turn off' : 'Turn on notifications'}</button>}
        {focus.notificationError && <p role="status" className="mt-2 text-xs text-muted">{focus.notificationError}</p>}
      </div></div>
    </div>
    <p className="mt-4 px-2 text-center text-[11px] leading-relaxed text-muted">Saved study time earns 1★ per full hour each day in the ranking. Pauses don’t count.{session?.mode === 'stopwatch' ? ' Sessions end after 24 hours.' : ''}</p>
  </Sheet>
}
