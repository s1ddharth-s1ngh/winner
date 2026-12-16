import { ArrowUpRight, BookOpen, Check, History, Pause, PencilLine, Play, Sparkles, Square } from 'lucide-react'
import { Link } from 'react-router'
import { useFocus } from '../app/focus'
import { useSheets } from '../app/AppShell'
import { STUDY_BONUS } from '../config/scoring'
import { elapsedFocus, focusClock, focusProgress } from '../domain/focus'
import { duration } from '../lib/format'
import { FocusStar } from './FocusStar'

const solid = 'inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#f7db9b] px-5 text-[15px] font-bold text-[#392b42] transition hover:bg-[#ffe9ba] active:scale-[.98]'
const ghost = 'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-white/10 px-4 text-sm font-semibold text-white ring-1 ring-white/15 transition hover:bg-white/15 active:scale-[.98]'

export function StudyCard({ minutes, stars }: { minutes: number; stars: number }) {
  const { openStudy, openStudyLog } = useSheets()
  const { session, now, change } = useFocus()
  const elapsed = session ? elapsedFocus(session, now) : 0
  const finished = session?.status === 'finished'
  const paused = session?.status === 'paused'
  const perStar = STUDY_BONUS.minutesPerStar
  // Without a session the star shows how close today's study is to the next full-hour star.
  const progress = session ? focusProgress(session, elapsed) : minutes === 0 ? 0 : ((minutes - 1) % perStar + 1) / perStar
  const clock = focusClock(session?.mode === 'timer' && !finished ? session.targetMs - elapsed : elapsed)

  return <section className="focus-sky relative mt-3 overflow-hidden rounded-[28px] p-5 text-white" aria-label="Study space">
    <div className="flex items-center justify-between gap-2 text-xs font-semibold">
      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[#eadcf6]"><BookOpen className="size-3.5" /> Study</span>
      <span className="inline-flex items-center gap-1.5 text-[#e3d3f0]"><span>{duration(minutes)} today</span><span className="rounded-full bg-[#f7db9b]/20 px-2 py-0.5 text-[#f7db9b]">{stars}★</span></span>
    </div>

    <div className="mt-2 flex items-center justify-between gap-1">
      <div className="min-w-0 flex-1">
        {session ? <>
          <p className="text-[11px] font-bold tracking-[.14em] text-[#cebadd] uppercase">{finished ? 'Session complete' : paused ? 'Paused' : session.mode === 'timer' ? 'Time left' : 'Time studied'}</p>
          <p role="timer" className="mt-1 font-mono text-[38px] leading-none font-medium tracking-[-.05em] tabular-nums">{clock}</p>
          <p className="mt-2 text-xs leading-relaxed text-[#d8c9e5]">{finished ? 'Great work. Save it to earn your stars.' : paused ? 'Your star is resting. Resume when ready.' : 'Your star is growing. Keep going!'}</p>
        </> : <>
          <h2 className="text-[23px] leading-tight font-bold tracking-tight whitespace-pre-line">{'Small steps.\nBrighter stars.'}</h2>
          <p className="mt-2 text-xs leading-relaxed text-[#d8c9e5]">{minutes === 0 ? `Study today and your star starts to grow. You earn 1★ for every full hour.` : `${duration(perStar - minutes % perStar)} more to earn your next ★.`}</p>
        </>}
      </div>
      <FocusStar small progress={progress} idle={!session} resting={paused} />
    </div>

    <div className="mt-3 grid gap-2">
      <button type="button" onClick={openStudy} className={solid}>
        {finished ? <Check className="size-[18px]" /> : session ? <Sparkles className="size-[18px]" /> : <Play className="size-[18px]" />}
        {finished ? 'Save study time' : session ? `Open ${session.mode === 'timer' ? 'timer' : 'stopwatch'}` : 'Start studying'}
      </button>
      {!session ? <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={openStudyLog} className={ghost}><PencilLine className="size-4" /> Log time</button>
        <Link to="/stats?tab=study" className={ghost}><History className="size-4" /> History</Link>
      </div> : !finished && <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => change(paused ? 'resume' : 'pause')} className={ghost}>{paused ? <Play className="size-4" /> : <Pause className="size-4" />}{paused ? 'Resume' : 'Pause'}</button>
        <button type="button" onClick={() => change('finish')} className={ghost}><Square className="size-4" /> Finish</button>
      </div>}
    </div>
  </section>
}

export function FocusMini({ onOpen }: { onOpen(): void }) {
  const { session, now } = useFocus()
  if (!session) return null
  const elapsed = elapsedFocus(session, now)
  return <div className="pointer-events-none fixed inset-x-0 bottom-[calc(72px+env(safe-area-inset-bottom))] z-40 px-4"><button type="button" onClick={onOpen} className="focus-sky pointer-events-auto mx-auto flex w-full max-w-sm items-center gap-3 rounded-full border border-white/15 px-4 py-3 text-left text-white shadow-lg"><Sparkles className="size-5 text-[#f8da94]" /><span className="flex-1 text-xs font-semibold">{session.status === 'finished' ? 'Your star is ready · Save session' : session.status === 'paused' ? 'Your star is resting · Resume' : 'Your star is growing'}</span><span className="font-mono text-sm tabular-nums">{focusClock(session.mode === 'timer' && session.status !== 'finished' ? session.targetMs - elapsed : elapsed)}</span><ArrowUpRight className="size-4" /></button></div>
}
