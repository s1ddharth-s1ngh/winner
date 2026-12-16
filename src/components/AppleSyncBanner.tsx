import { Check, Heart, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import type { AutoSyncPhase } from '../native/appleHealth'
import { cx } from './ui'

/** Apple-style pill that drops in from the top while Winner waits for Apple Health. */
export default function AppleSyncBanner({ phase, testing, kept, onDismiss }: { phase: AutoSyncPhase; testing: boolean; kept: boolean; onDismiss: () => void }) {
  // Keep the last visible content while the pill slides away.
  const [p, setP] = useState<Exclude<AutoSyncPhase, 'idle'>>('syncing')
  if (phase !== 'idle' && phase !== p) setP(phase)
  const open = phase !== 'idle'

  const title = p === 'done' ? 'Apple Health synced' : p === 'late' ? 'Couldn’t reach Apple Health' : 'Syncing Apple Health'
  const text =
    p === 'done' ? (kept ? 'Hand-entered values for today were kept.' : 'Your steps, stairs and sleep are up to date.')
    : p === 'late' ? (testing ? 'Nothing arrived. Check the automation in Shortcuts.' : 'Unlock your iPhone and try Sync now.')
    : testing ? 'Checking that your automation works…' : 'Getting your steps, stairs and sleep…'

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center px-4 pt-[max(env(safe-area-inset-top),12px)]">
      <div
        role="status"
        aria-live="polite"
        aria-hidden={!open}
        className={cx(
          'w-full max-w-sm rounded-[24px] bg-[var(--nav-bg)] px-3.5 py-3 shadow-[0_12px_40px_-12px_rgb(0_0_0/0.35)] ring-1 ring-line backdrop-blur-xl',
          'transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]',
          open ? 'pointer-events-auto translate-y-0 opacity-100' : '-translate-y-[140%] opacity-0',
        )}
      >
        <div className="flex items-center gap-3">
          <span className={cx('grid size-9 shrink-0 place-items-center rounded-full', p === 'done' ? 'bg-steps-soft text-steps-strong' : p === 'late' ? 'bg-surface-2 text-muted' : 'bg-sleep-soft text-sleep-strong')}>
            {p === 'done' ? <Check key="done" className="size-[18px] animate-pop" strokeWidth={2.6} />
              : <Heart key="heart" className={cx('size-[18px]', p === 'syncing' && 'animate-beat motion-reduce:animate-none')} fill="currentColor" strokeWidth={0} />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-bold leading-tight">{title}</p>
            <p className="mt-0.5 text-xs leading-snug text-muted">{text}</p>
          </div>
          {p === 'late' && <>
            <Link to="/settings" onClick={onDismiss} className="shrink-0 text-xs font-semibold text-brand">Settings</Link>
            <button type="button" aria-label="Dismiss" onClick={onDismiss} className="grid size-7 shrink-0 place-items-center rounded-full text-faint"><X className="size-4" /></button>
          </>}
        </div>
        {p !== 'late' && (
          <div className="mt-3 h-1 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-label="Apple Health sync" aria-valuetext={p === 'done' ? 'Complete' : 'In progress'}>
            {p === 'done'
              ? <div className="h-full origin-left animate-fill rounded-full bg-steps" />
              : <div className="h-full w-2/5 animate-sync-bar rounded-full bg-brand motion-reduce:w-1/3 motion-reduce:animate-none" />}
          </div>
        )}
      </div>
    </div>
  )
}
