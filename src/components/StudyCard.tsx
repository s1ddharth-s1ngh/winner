import { ArrowUpRight, BookOpen, Play, Sparkles } from 'lucide-react'
import { Link } from 'react-router'
import { useFocus } from '../app/focus'
import { useSheets } from '../app/AppShell'
import { elapsedFocus, focusClock } from '../domain/focus'
import { duration } from '../lib/format'
import { FocusStar } from './FocusStar'

export function StudyCard({ minutes, stars }: { minutes: number; stars: number }) {
  const { openStudy } = useSheets()
  const { session, now } = useFocus()
  const elapsed = session ? elapsedFocus(session, now) : 0
  return <section className="focus-sky relative mt-3 overflow-hidden rounded-[26px] p-5 text-white" aria-label="Study space">
    <div className="flex items-center justify-between text-xs"><span className="inline-flex items-center gap-1.5 text-[#eadcf6]"><BookOpen className="size-3.5" /> Your study space</span><span className="text-[#cebadd]">{duration(minutes)} today · {stars}★</span></div>
    <div className="mt-3 flex items-center justify-between gap-2"><div><h2 className="text-[23px] leading-tight font-bold tracking-tight">{session ? session.status === 'finished' ? 'You made time to shine.' : 'Your little star is growing.' : 'Small steps.\nBrighter stars.'}</h2><p className="mt-2 max-w-52 text-xs leading-relaxed text-[#d8c9e5]">{session ? `${focusClock(elapsed)} studied · ${session.status === 'paused' ? 'Taking a breath' : session.status === 'finished' ? 'Ready to save' : 'Keep going, you’ve got this'}` : 'A quiet moment for your next big thing.'}</p></div><FocusStar small progress={session ? Math.min(1, elapsed / (session.mode === 'timer' ? session.targetMs : 3600_000)) : .35} resting={session?.status === 'paused'} /></div>
    <div className="mt-4 flex items-center justify-between gap-3"><button type="button" onClick={openStudy} className="inline-flex h-11 items-center gap-2 rounded-full bg-[#f7db9b] px-5 text-sm font-bold text-[#392b42] transition hover:bg-[#ffe9ba]">{session ? <Sparkles className="size-4" /> : <Play className="size-4" />}{session ? 'Back to my star' : 'Study now'}</button><Link to="/stats?tab=study" className="inline-flex items-center gap-1 text-xs font-semibold text-[#e1d3ed]">History <ArrowUpRight className="size-3.5" /></Link></div>
  </section>
}

export function FocusMini({ onOpen }: { onOpen(): void }) {
  const { session, now } = useFocus()
  if (!session) return null
  const elapsed = elapsedFocus(session, now)
  return <div className="pointer-events-none fixed inset-x-0 bottom-[calc(72px+env(safe-area-inset-bottom))] z-40 px-4"><button type="button" onClick={onOpen} className="focus-sky pointer-events-auto mx-auto flex w-full max-w-sm items-center gap-3 rounded-full border border-white/15 px-4 py-3 text-left text-white shadow-lg"><Sparkles className="size-5 text-[#f8da94]" /><span className="flex-1 text-xs font-semibold">{session.status === 'finished' ? 'Your star is ready · Save session' : session.status === 'paused' ? 'Your star is resting · Resume' : 'Your star is growing'}</span><span className="font-mono text-sm tabular-nums">{focusClock(session.mode === 'timer' && session.status !== 'finished' ? session.targetMs - elapsed : elapsed)}</span><ArrowUpRight className="size-4" /></button></div>
}
