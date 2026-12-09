import { Bell, BellRing, Check, ChevronRight, Pause, Play, Sparkles, Square, Timer, TimerReset } from 'lucide-react'
import { useState } from 'react'
import { useFocus } from '../../app/focus'
import { FocusStar } from '../../components/FocusStar'
import { Button, Segmented, Sheet, cx } from '../../components/ui'
import { useToast } from '../../components/toast'
import { elapsedFocus, focusClock, focusMessage, type FocusMode } from '../../domain/focus'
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
  const progress = session ? Math.min(1, elapsed / (session.mode === 'timer' ? session.targetMs : 60 * 60_000)) : 0
  const finished = session?.status === 'finished'
  const paused = session?.status === 'paused'
  const shown = session ? session.mode === 'timer' && !finished ? session.targetMs - elapsed : elapsed : mode === 'timer' ? minutes * 60_000 : 0
  const support = focusNotificationSupport()
  const close = () => { setConfirmDiscard(false); onClose() }

  return <Sheet open={open} onClose={close} title="Your study space">
    <div className="focus-sky relative overflow-hidden rounded-[28px] px-5 pt-5 pb-6 text-center text-white">
      <div className="relative z-10">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[10px] font-bold tracking-[.16em] text-[#e9dcfb] uppercase"><Sparkles className="size-3" /> {finished ? 'A little brighter' : paused ? 'A moment to breathe' : 'Make time to shine'}</span>
        <FocusStar progress={progress} resting={paused} compact={!session} />
        <p className="-mt-1 text-[11px] font-semibold tracking-[.18em] text-[#c3b5d8] uppercase">{finished ? 'Time well spent' : session ? paused ? 'Paused' : session.mode === 'timer' ? 'Time to focus' : 'Time spent growing' : 'Your next little adventure'}</p>
        <p role="timer" aria-label={finished ? 'Study time' : 'Study clock'} className="mt-1 font-mono text-[48px] leading-tight font-medium tracking-[-.06em] tabular-nums">{focusClock(shown)}</p>
        <p className="mx-auto mt-3 min-h-10 max-w-60 text-[13px] leading-relaxed text-[#e0d4eb]">{paused ? 'Rest is part of growing. Your star will wait for you.' : finished ? 'You showed up for yourself. That’s how bright things begin.' : focusMessage(progress)}</p>
        {session?.subject && <p className="mt-3 truncate text-xs text-[#cbb8de]">{session.subject}</p>}
      </div>
    </div>

    {!session ? <>
      <Segmented className="mt-5" value={mode} onChange={setMode} options={[{ value: 'timer', label: <><Timer className="size-4" /> Timer</> }, { value: 'stopwatch', label: <><TimerReset className="size-4" /> Stopwatch</> }]} />
      {mode === 'timer' ? <>
        <div className="mt-4 grid grid-cols-4 gap-2">{[15, 25, 45, 60].map((value) => <button key={value} type="button" aria-pressed={minutes === value} onClick={() => setMinutes(value)} className={cx('rounded-2xl py-3 text-sm font-bold transition', minutes === value ? 'bg-brand text-white' : 'bg-surface-2 text-muted')}>{value}<span className="ml-1 text-[10px] font-medium">min</span></button>)}</div>
        <label className="mt-3 flex items-center justify-between gap-3 px-1 text-sm text-muted">A little more or less?
          <span className="flex items-center gap-2"><input aria-label="Timer duration in minutes" type="number" inputMode="numeric" min={1} max={240} value={minutes || ''} onChange={(e) => setMinutes(Number(e.target.value))} className="w-16 rounded-xl bg-surface-2 p-2 text-center font-semibold text-ink" /> min</span>
        </label>
      </> : <p className="mt-4 rounded-2xl bg-surface-2 p-4 text-sm leading-relaxed text-muted">No finish line. Start your clock, settle in, and stop when you’re ready. Your star grows with every minute.</p>}
      <label className="mt-4 block text-xs font-semibold text-muted">What are you working on? <span className="font-normal">Optional</span>
        <input value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} placeholder="A chapter, a big idea, a fresh start…" className="mt-2 w-full rounded-2xl bg-surface-2 px-4 py-3 text-sm font-normal text-ink placeholder:text-faint" />
      </label>
      <Button icon={Play} className="mt-5 w-full" disabled={mode === 'timer' && (!Number.isInteger(minutes) || minutes < 1 || minutes > 240)} onClick={() => { setConfirmDiscard(false); focus.start(mode, mode === 'timer' ? minutes : 60, subject) }}>Let’s grow a star</Button>
    </> : finished ? <div className="mt-5">
      <p className="mb-3 text-center text-sm text-muted">{Math.floor(elapsed / 60_000)} full minutes ready to save · {session.date}</p>
      <Button icon={Check} className="w-full" loading={focus.busy} disabled={elapsed < 60_000} onClick={async () => { if (await focus.save()) { toast('Study saved. A little brighter ✨'); close() } }}>Save my study time</Button>
      {elapsed < 60_000 && <p className="mt-2 text-center text-xs text-muted">Sessions need at least one full minute to be saved.</p>}
    </div> : <>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <Button className="px-3 text-sm" variant="secondary" icon={paused ? Play : Pause} onClick={() => focus.change(paused ? 'resume' : 'pause')}>{paused ? 'Keep growing' : 'Take a breath'}</Button>
        <Button icon={Square} onClick={() => focus.change('finish')}>Finish</Button>
      </div>
      <p className="mt-3 text-center text-xs text-muted">You can close this panel. Your session stays with you.</p>
    </>}

    {focus.error && <p role="alert" className="mt-3 rounded-2xl bg-danger-soft p-3 text-sm text-danger">{focus.error}</p>}

    {session && <div className="mt-3 text-center">{confirmDiscard ? <div className="rounded-2xl bg-danger-soft p-3">
      <p className="text-sm text-danger">Discard this session and its unsaved minutes?</p>
      <div className="mt-2 flex justify-center gap-4"><button type="button" disabled={focus.busy} onClick={() => { focus.discard(); setConfirmDiscard(false) }} className="p-2 text-sm font-bold text-danger">Discard session</button><button type="button" onClick={() => setConfirmDiscard(false)} className="p-2 text-sm font-semibold">Keep it</button></div>
    </div> : <button type="button" disabled={focus.busy} onClick={() => setConfirmDiscard(true)} className="p-2 text-xs text-muted">Discard session</button>}</div>}

    <div className="mt-5 rounded-[22px] border border-line p-4">
      <div className="flex items-start gap-3"><span className="mt-1 text-brand"><Bell className="size-5" /></span><div className="min-w-0 flex-1">
        <p className="text-sm font-bold">A little encouragement, nearby</p>
        <p className="mt-1 text-xs leading-relaxed text-muted">{support === 'android' ? 'Keep your study clock in your notifications. Completion alerts may arrive a little later when your phone is saving battery.' : support === 'web' ? 'Get a study message and a completion alert while Winner is active. On iPhone and the web, notifications can’t show a live clock or reliably alert you while the app is closed.' : 'Notifications aren’t available in this browser. On iPhone, add Winner to your Home Screen and open it there. Your study clock already works here.'}</p>
        {support !== 'unavailable' && <button type="button" disabled={permissionBusy} aria-pressed={focus.notifications} onClick={async () => { setPermissionBusy(true); await focus.toggleNotifications(); setPermissionBusy(false) }} className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-brand disabled:opacity-50"><BellRing className="size-3.5" /> {permissionBusy ? 'Checking…' : focus.notifications ? 'Notifications on · Turn off' : 'Enable study notifications'}</button>}
        {focus.notificationError && <p role="status" className="mt-2 text-xs text-muted">{focus.notificationError}</p>}
      </div></div>
    </div>
    <p className="mt-4 px-2 text-center text-[11px] leading-relaxed text-muted">Your star grows for motivation. Saved minutes earn 1★ per full hour each day in the ranking. Pauses don’t count.{session?.mode === 'stopwatch' ? ' Sessions end after 24 hours.' : ''}</p>
    {!session && <button type="button" onClick={onManual} className="mt-4 flex w-full items-center justify-center gap-1 py-2 text-sm font-semibold text-brand">Already studied? Log it manually <ChevronRight className="size-4" /></button>}
  </Sheet>
}
