import { ArrowUpRight, Copy, Heart, KeyRound, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLive } from '../app/hooks'
import { useSession } from '../app/session'
import { Button, Card, Chip, buttonClass } from '../components/ui'
import { useToast } from '../components/toast'
import { repo } from '../data/repo'
import { timeAgo } from '../lib/dates'
import { APPLE_AUTOMATION_LABEL, createAutomationKey, latestAppleSync, personalShortcutUrl, prepareAppleSync, useAppleShortcut } from '../native/appleHealth'
import { APPLE_SHORTCUT_RELEASE, consumeAppleHealthReturn, isStandalone, shortcutFileUrl } from '../native/appleHealthSetup'
import { isIOS } from '../native/health'
import type { ApiToken } from '../domain/types'

export default function AppleHealthCard() {
  const { user, profile } = useSession()
  const toast = useToast()
  const [version, setVersion] = useState(0)
  const tokens = useLive(() => repo.listTokens(), [user.id, version])
  const metrics = useLive(() => repo.listHealthMetrics(), [user.id, version])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const preparing = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const sync = useAppleShortcut((message, failed) => {
    toast(message, failed ? 'error' : undefined)
    setNotice(failed ? message : null)
    setVersion((v) => v + 1)
  })
  const ready = repo.kind === 'supabase'
  const iphone = isIOS()
  const last = latestAppleSync(tokens.data ?? [])
  const connected = !!last
  const canConnect = ready && iphone && !tokens.loading && !tokens.error

  useEffect(() => {
    const result = consumeAppleHealthReturn()
    if (result === 'cancelled') toast('Sync paused. Tap Sync now when you’re ready.')
    if (result === 'error') toast('The shortcut could not finish. Try again and allow its permissions.', 'error')
  }, [toast])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try { await action(); setVersion((v) => v + 1) }
    catch (e) { toast((e as Error).message, 'error') }
    finally { setBusy(false) }
  }
  const syncNow = async () => {
    if (!canConnect || preparing.current || sync.busy) return
    preparing.current = true
    setBusy(true)
    setNotice(null)
    try {
      const { before, url } = await prepareAppleSync(profile.timezone)
      setVersion((v) => v + 1)
      sync.run(before, url)
    } catch {
      if (alive.current) setNotice('Could not prepare the sync. Check your internet connection and try again.')
    } finally { preparing.current = false; if (alive.current) setBusy(false) }
  }
  const automatic = (open: boolean) => <AutomaticSync tokens={tokens.data ?? []} open={open} disabled={!canConnect} onChange={() => setVersion((v) => v + 1)} />
  const syncButton = <>
    <Button variant={connected ? 'primary' : 'secondary'} icon={RefreshCw} loading={sync.busy || busy} disabled={!canConnect} onClick={() => void syncNow()} className="mt-4 w-full">Sync now</Button>
    {isStandalone() && <p className="mt-2 text-xs text-muted">Shortcuts opens for a moment. Switch back to Winner when it finishes.</p>}
  </>

  return <Card className="p-4">
    <div className="flex items-start gap-3">
      <span className="rounded-2xl bg-sleep-soft p-3 text-sleep-strong"><Heart className="size-5" /></span>
      <div className="min-w-0 flex-1">
        <h3 className="font-bold">Apple Health</h3>
        <p className="text-[13px] text-muted">Your daily activity, without typing it in.</p>
      </div>
    </div>
    <div className="mt-3" role="status"><Chip tone={connected ? 'steps' : 'brand'}>{connected ? 'Connected' : 'Not connected'}</Chip></div>
    {tokens.error && <p role="alert" className="mt-3 text-sm text-danger">Could not check your connection. <button className="underline" onClick={() => setVersion((v) => v + 1)}>Try again</button></p>}
    {connected && <p className="mt-3 text-[13px] text-muted">Last received {timeAgo(last!)}.</p>}
    {connected && now - Date.parse(last!) > 24 * 60 * 60_000 && <p className="mt-2 text-sm text-muted">It’s been a while. Unlock your iPhone and tap Sync now.</p>}

    {!ready ? <p className="mt-3 text-sm text-muted">Apple Health is available when you sign in to the connected app. This is the local demo.</p>
      : !iphone ? <p className="mt-3 text-sm text-muted">Open Winner on your iPhone to {connected ? 'sync' : 'connect Apple Health'}.</p>
        : connected ? <>{syncButton}{automatic(false)}</>
          : <>{automatic(true)}<p className="mt-4 text-xs text-muted">Shortcut already added? Sync now works without the automation too.</p>{syncButton}</>}

    {sync.busy && <div className="mt-3 text-sm text-muted" role="status">
      <p>Approve the permissions in Shortcuts. We’ll check for your data when you return.</p>
      <button className="mt-2 font-semibold text-brand" onClick={() => { sync.cancel(); setNotice('No data received yet. Tap again to reopen Shortcuts.') }}>Shortcuts didn’t open?</button>
    </div>}
    {notice && <p role="alert" className="mt-3 text-sm text-muted">{notice}</p>}

    {!!metrics.data?.length && <details className="mt-4 rounded-2xl border border-line p-3">
      <summary className="cursor-pointer text-sm font-bold">Your private measurements</summary>
      <p className="mt-3 text-[13px] text-muted">Only the measurements you allow. These do not affect rankings.</p>
      {metrics.error && <p role="alert" className="mt-2 text-sm text-danger">Could not refresh measurements.</p>}
      {metrics.data.map((day) => <div key={day.date} className="mt-3 border-t border-line pt-3">
        <p className="text-xs font-semibold text-muted">{day.date}</p>
        <dl className="mt-2 space-y-1 text-sm">
          {([
            ['Distance', day.distance_km, 'km'], ['Active energy', day.active_energy_kcal, 'kcal'],
            ['Exercise', day.exercise_minutes, 'min'], ['Resting heart rate', day.resting_heart_rate_bpm, 'bpm'], ['Weight', day.weight_kg, 'kg'],
          ] as const).filter(([, value]) => value !== null).map(([label, value, unit]) => <div key={label} className="flex justify-between gap-2"><dt>{label}</dt><dd className="font-semibold">{value} {unit}</dd></div>)}
        </dl>
      </div>)}
      <Button variant="secondary" icon={Trash2} loading={busy} className="mt-3 w-full" onClick={() => {
        if (confirm('Delete all private measurements? To stop future uploads, turn off their access in Shortcuts. Steps, stairs and sleep are kept.')) void run(async () => { await repo.deleteHealthMetrics(); toast('Private measurements deleted') })
      }}>Delete private measurements</Button>
    </details>}

    {!!tokens.data?.length && <details className="mt-4 rounded-2xl border border-line p-3">
      <summary className="cursor-pointer text-sm font-bold">Manage connections</summary>
      <p className="mt-2 text-xs text-muted">Disconnect to stop future uploads. Previously received data stays.</p>
      {tokens.data.map((token) => <div key={token.id} className="mt-3 flex items-center gap-2">
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{token.label}</p><p className="text-xs text-muted">{token.last_used_at ? `Last received ${timeAgo(token.last_used_at)}` : 'No data received yet'}</p></div>
        <Button variant="secondary" disabled={busy || sync.busy} aria-label={`Disconnect ${token.label}`} onClick={() => {
          if (confirm(`Disconnect ${token.label}? Its shortcut will stop syncing.`)) void run(async () => {
            await repo.revokeToken(token.id)
            toast('Disconnected')
          })
        }}>Disconnect</Button>
      </div>)}
    </details>}
  </Card>
}

/**
 * One personal shortcut with the automatic sync key already inside: it syncs from Sync now (whose input wins)
 * and on its own from an iPhone automation. Nothing to paste.
 */
function AutomaticSync({ tokens, open, disabled, onChange }: { tokens: ApiToken[]; open: boolean; disabled: boolean; onChange: () => void }) {
  const toast = useToast()
  // Shown once and kept only in memory: the server stores a hash.
  const [key, setKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const standalone = isStandalone()
  const existing = tokens.find((token) => token.label === APPLE_AUTOMATION_LABEL)
  const link = key ? personalShortcutUrl(key) : null
  const copy = async (text: string, done: string) => {
    try { await navigator.clipboard.writeText(text); toast(done) }
    catch { toast('Press and hold the link below to copy it.', 'error') }
  }
  const create = async () => {
    if (existing && !confirm('Create a new install link? The shortcut you added before stops syncing by itself until you add the new one.')) return
    setBusy(true)
    try {
      const fresh = await createAutomationKey()
      setKey(fresh)
      onChange()
      if (standalone) await copy(personalShortcutUrl(fresh), 'Link copied. Paste it in Safari.')
    } catch { toast('Could not create the link. Check your internet connection and try again.', 'error') }
    finally { setBusy(false) }
  }
  return <details className="mt-4 rounded-2xl border border-line p-3" open={open || !!key || undefined}>
    <summary className="cursor-pointer text-sm font-bold">{open ? 'Set up Apple Health' : 'Automatic sync'}</summary>
    <p className="mt-2 text-[13px] text-muted">{!existing ? 'One personal shortcut syncs when you tap Sync now and by itself when you open an app you use often. Your key is already inside it: nothing to paste.'
      : existing.last_used_at ? `Last automatic sync ${timeAgo(existing.last_used_at)}.` : 'Personal shortcut created. No automatic sync received yet.'}</p>
    <ol className="mt-3 space-y-4 text-sm">
      <li><strong>1. Add your personal shortcut</strong>
        <span className="mt-0.5 block text-muted">{standalone ? 'Tap the button, paste the copied link in Safari and tap Add Shortcut.' : 'Open the link and tap Add Shortcut.'} Choose Replace if asked. Release {APPLE_SHORTCUT_RELEASE}.</span>
        {!link ? <Button variant={existing ? 'secondary' : 'primary'} icon={KeyRound} loading={busy} disabled={disabled} className="mt-2 w-full" onClick={() => void create()}>{existing ? 'Create a new install link' : 'Create install link'}</Button>
          : <>
            {standalone
              ? <Button icon={Copy} className="mt-2 w-full" onClick={() => void copy(link, 'Link copied. Paste it in Safari.')}>Copy install link</Button>
              : <a href={link} className={buttonClass('primary', 'mt-2 w-full')}><ArrowUpRight className="size-[18px]" strokeWidth={2.2} />Add Winner shortcut</a>}
            <p className="mt-2 select-all break-all rounded-xl bg-surface p-3 text-xs">{link}</p>
            <p className="mt-1 text-xs text-muted">Shown only now. If you lose it, create a new one.</p>
            <details className="mt-2 text-xs text-muted">
              <summary className="cursor-pointer font-semibold">The link shows an error?</summary>
              <p className="mt-1">Add the standard shortcut instead and paste this key when Shortcuts asks for it.</p>
              <div className="mt-2 flex gap-2">
                <Button variant="secondary" icon={Copy} className="flex-1" onClick={() => void copy(shortcutFileUrl(window.location.origin), 'Standard link copied. Paste it in Safari.')}>Standard link</Button>
                <Button variant="secondary" icon={KeyRound} className="flex-1" onClick={() => void copy(key!, 'Key copied. Paste it in Shortcuts.')}>Copy key</Button>
              </div>
            </details>
          </>}
      </li>
      <li><strong>2. Run it once by hand</strong>
        <span className="mt-0.5 block text-muted">After walking a bit, open Shortcuts, tap Winner for Life sync and allow Health access. Then check here that Last automatic sync updates.</span></li>
      <li><strong>3. Create the automation, once</strong>
        <span className="mt-0.5 block text-muted">iOS has no link that creates an automation, and Winner cannot appear in its app list (Home Screen web apps are not listed). Pick apps you open often instead:</span>
        <span className="mt-1 block text-muted">Shortcuts → Automation tab → + → App → Choose: tick e.g. WhatsApp, Instagram, Safari → Done → keep Is Opened, select Run Immediately → Next → pick Winner for Life sync from the list of shortcuts.</span>
        <span className="mt-1 block text-muted">Optional: a second automation with Charger → Is Connected. iOS cannot read Health while the iPhone is locked, so time-of-day automations rarely sync.</span>
        <a href="shortcuts://" className="mt-2 inline-flex items-center gap-1 font-semibold text-brand"><ArrowUpRight className="size-4" />Open Shortcuts</a></li>
    </ol>
    <p className="mt-3 text-xs text-muted">The key inside lets the shortcut send activity to your account: do not share it. A new install link stops the old shortcut.</p>
  </details>
}
