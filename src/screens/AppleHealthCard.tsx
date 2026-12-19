import { ArrowUpRight, Check, Copy, Heart, KeyRound, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLive } from '../app/hooks'
import { useSession } from '../app/session'
import { Button, Card, Chip, buttonClass, cx } from '../components/ui'
import { useToast } from '../components/toast'
import { repo } from '../data/repo'
import { timeAgo } from '../lib/dates'
import { APPLE_AUTOMATION_LABEL, appleRunUrl, createAutomationKey, latestAppleSync, prepareAppleSync, useAppleShortcut } from '../native/appleHealth'
import { APPLE_SHORTCUT_RELEASE, appleShortcutInstallUrl, consumeAppleHealthReturn, isStandalone, readAppleSetup, saveAppleSetup, shortcutFileUrl, shortcutInstallHref, type AppleSetup } from '../native/appleHealthSetup'
import { isIOS } from '../native/health'
import type { ApiToken } from '../domain/types'

const sharedInstallUrl = appleShortcutInstallUrl(import.meta.env.VITE_APPLE_HEALTH_SHORTCUT_URL)

export default function AppleHealthCard() {
  const { user, profile } = useSession()
  const toast = useToast()
  const [version, setVersion] = useState(0)
  const tokens = useLive(() => repo.listTokens(), [user.id, version])
  const metrics = useLive(() => repo.listHealthMetrics(), [user.id, version])
  const [setup, setSetup] = useState(() => readAppleSetup(user.id))
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [fileLink, setFileLink] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  // Credentials live only in memory until the handoff succeeds or the card unmounts.
  const prepared = useRef<{ url: string; connection: ApiToken } | null>(null)
  const preparing = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; prepared.current = null }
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
  const pendingId = setup?.step === 'waiting' ? setup.tokenId : null
  const pending = tokens.data?.find((token) => token.id === pendingId)
  const last = latestAppleSync(tokens.data ?? [])
  // An older connection's receipt must not complete a new setup attempt.
  const connected = !!last && (!setup || !!pending?.last_used_at)
  const canConnect = ready && iphone && !tokens.loading && !tokens.error
  const standalone = isStandalone()
  const installHref = shortcutInstallHref(sharedInstallUrl, standalone)

  const changeSetup = (next: AppleSetup | null) => {
    saveAppleSetup(user.id, next)
    setSetup(next)
    setNotice(null)
  }
  useEffect(() => {
    const result = consumeAppleHealthReturn()
    if (result === 'cancelled') toast('Setup paused. Tap Connect Apple Health when you’re ready.')
    if (result === 'error') toast('The shortcut could not finish. Try again and allow its permissions.', 'error')
  }, [toast])
  useEffect(() => {
    if (pending?.last_used_at) {
      prepared.current = null
      saveAppleSetup(user.id, null)
    }
  }, [pending?.last_used_at, user.id])
  // Re-check automatically, including after iOS has unloaded the page.
  useEffect(() => {
    if (!pendingId || pending?.last_used_at) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') setVersion((v) => v + 1)
    }, 5000)
    const timeout = setTimeout(() => clearInterval(timer), 120_000)
    return () => { clearInterval(timer); clearTimeout(timeout) }
  }, [pendingId, pending?.last_used_at])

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
  const connect = async () => {
    if (!canConnect || preparing.current || sync.busy) return
    preparing.current = true
    setBusy(true)
    setNotice(null)
    try {
      if (!prepared.current) {
        // A discarded setup has no recoverable secret. Revoke only its unused key.
        if (pendingId) {
          const current = (await repo.listTokens()).find((token) => token.id === pendingId)
          if (current?.last_used_at) { setVersion((v) => v + 1); return }
          if (current) await repo.revokeToken(current.id)
        }
        const { token, connection } = await repo.createAppleHealthConnection()
        if (!alive.current) { await repo.revokeToken(connection.id); return }
        try {
          prepared.current = { url: appleRunUrl(token, profile.timezone), connection }
        } catch (error) { await repo.revokeToken(connection.id); throw error }
      }
      const handoff = prepared.current
      changeSetup({ step: 'waiting', tokenId: handoff.connection.id })
      setVersion((v) => v + 1)
      sync.run([handoff.connection], handoff.url)
    } catch {
      if (alive.current) setNotice('Could not prepare your connection. Check your internet connection and try again.')
    } finally { preparing.current = false; if (alive.current) setBusy(false) }
  }
  // Runs on the tap that follows the link / copies the address; Try connection waits for the return.
  const addShortcut = () => {
    // Keep the pending ID so reinstall/reload can still revoke an abandoned key.
    if (!pendingId) changeSetup({ step: 'connect' })
  }
  const copyFileLink = async () => {
    addShortcut()
    const link = shortcutFileUrl(window.location.origin)
    setFileLink(link)
    try { await navigator.clipboard.writeText(link); toast('Link copied. Paste it in Safari.') }
    catch { setNotice('Press and hold the link below to copy it, then paste it in Safari.') }
  }
  // A real link where iOS can follow it (Apple share link, or a Safari tab); otherwise copy the file address.
  const addLink = (className: string, children: ReactNode) => installHref
    ? <a href={installHref} onClick={addShortcut} aria-disabled={!canConnect} className={cx(className, !canConnect && 'pointer-events-none opacity-50')}>{children}</a>
    : <button type="button" disabled={!canConnect || busy} onClick={() => void copyFileLink()} className={className}>{children}</button>

  return <Card className="p-4">
    <div className="flex items-start gap-3">
      <span className="rounded-2xl bg-sleep-soft p-3 text-sleep-strong"><Heart className="size-5" /></span>
      <div className="min-w-0 flex-1">
        <h3 className="font-bold">Apple Health</h3>
        <p className="text-[13px] text-muted">Your daily activity, without typing it in.</p>
      </div>
    </div>
    <div className="mt-3" role="status"><Chip tone={connected ? 'steps' : 'brand'}>{connected ? 'Connected' : pendingId ? 'Waiting for your first sync' : 'Not connected'}</Chip></div>
    {tokens.error && <p role="alert" className="mt-3 text-sm text-danger">Could not check your connection. <button className="underline" onClick={() => setVersion((v) => v + 1)}>Try again</button></p>}

    {connected ? <>
      <p className="mt-3 text-[13px] text-muted">Last received {timeAgo(last!)}. Sync whenever you want to bring in your latest activity.</p>
      {now - Date.parse(last!) > 24 * 60 * 60_000 && <p className="mt-2 text-sm text-muted">It’s been a while. Unlock your iPhone and tap Sync now.</p>}
      <Button icon={RefreshCw} loading={sync.busy || busy} disabled={!canConnect} onClick={() => void syncNow()} className="mt-4 w-full">Sync now</Button>
      {isStandalone() && <p className="mt-2 text-xs text-muted">Shortcuts opens for a moment. Switch back to Winner when it finishes. The shortcut syncs on its own only after you set up Automatic sync below.</p>}
      {canConnect && <AutomaticSync tokens={tokens.data ?? []} installHref={installHref} onChange={() => setVersion((v) => v + 1)} />}
    </> : <>
      {!ready ? <p className="mt-3 text-sm text-muted">Apple Health is available when you sign in to the connected app. This is the local demo.</p>
        : !iphone ? <p className="mt-3 text-sm text-muted">Open Winner on your iPhone to connect Apple Health.</p>
          : <div className="mt-4 rounded-2xl bg-surface-2 p-4">
              <ol className="space-y-3 text-sm">
                <li className="flex gap-3"><span className="font-bold text-brand">1</span><span><strong>Add the Winner shortcut</strong><span className="mt-0.5 block text-muted">{sharedInstallUrl ? 'Tap Add Shortcut when Apple opens it.' : standalone ? 'The Home Screen app cannot open the file itself. Tap Copy install link, paste it in Safari, then tap Add Shortcut. Do not run it from there.' : 'When the file opens, choose the option to add it to Shortcuts, then tap Add Shortcut. Do not run it from there.'} This is release {APPLE_SHORTCUT_RELEASE}. If you already have a “Winner for Life sync” shortcut, delete it first or choose Replace, so the old release cannot run.</span></span></li>
                <li className="flex gap-3"><span className="font-bold text-brand">2</span><span><strong>Come back and try the connection</strong><span className="mt-0.5 block text-muted">Return to Winner and tap Try connection. Approve the permissions you want to share.</span></span></li>
              </ol>
              <p className="mt-3 text-xs text-muted">Your account is filled in automatically. Nothing to copy or type.</p>
              {!setup || setup.step === 'add' ? <>
                {addLink(buttonClass('primary', 'mt-4 w-full'), installHref ? <><ArrowUpRight className="size-[18px]" strokeWidth={2.2} />Add Winner shortcut</> : <><Copy className="size-[18px]" strokeWidth={2.2} />Copy install link</>)}
              </> : <>
                <Button icon={Check} className="mt-4 w-full" disabled={!canConnect || sync.busy} loading={busy} onClick={() => void connect()}>Try connection</Button>
                {!sync.busy && addLink('mt-3 block w-full text-center text-sm font-semibold text-brand disabled:opacity-50', installHref ? 'Add shortcut again' : 'Copy install link again')}
              </>}
              {fileLink && !installHref && <p className="mt-3 select-all break-all rounded-xl bg-surface p-3 text-xs">{fileLink}</p>}
              <p className="mt-3 text-xs text-muted">By connecting, you send the Health data you allow to your Winner account. Steps, stairs and sleep follow your group sharing settings. Other measurements stay private.</p>
            </div>}
    </>}

    {sync.busy && <div className="mt-3 text-sm text-muted" role="status">
      <p>Approve the permissions in Shortcuts. We’ll check for your data when you return.</p>
      <button className="mt-2 font-semibold text-brand" onClick={() => { sync.cancel(); setNotice('No data received yet. Tap again to reopen Shortcuts.') }}>Shortcuts didn’t open?</button>
    </div>}
    {notice && <p role="alert" className="mt-3 text-sm text-muted">{notice}</p>}
    {!iphone && connected && <p className="mt-2 text-sm text-muted">Open Winner on your iPhone to sync.</p>}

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
            if (token.id === pendingId) { prepared.current = null; changeSetup({ step: 'add' }) }
            toast('Disconnected')
          })
        }}>Disconnect</Button>
      </div>)}
      {connected && <button className="mt-4 text-sm font-semibold text-brand" onClick={() => changeSetup({ step: 'add' })}>Connect this iPhone again</button>}
    </details>}
  </Card>
}

/** Key pasted into the shortcut once, so iPhone automations can sync without Winner passing it in. */
function AutomaticSync({ tokens, installHref, onChange }: { tokens: ApiToken[]; installHref: string | null; onChange: () => void }) {
  const toast = useToast()
  // Shown once and kept only in memory: the server stores a hash.
  const [key, setKey] = useState<string | null>(null)
  const [fileLink, setFileLink] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const existing = tokens.find((token) => token.label === APPLE_AUTOMATION_LABEL)
  const copy = async (text: string, done: string) => {
    try { await navigator.clipboard.writeText(text); toast(done) }
    catch { toast('Press and hold the text below to copy it.', 'error') }
  }
  const copyInstallLink = () => {
    const link = shortcutFileUrl(window.location.origin)
    setFileLink(link)
    void copy(link, 'Link copied. Paste it in Safari.')
  }
  const create = async () => {
    if (existing && !confirm('Create a new key? The shortcut with the old key stops syncing until you add it again with the new key.')) return
    setBusy(true)
    try { setKey(await createAutomationKey()); onChange() }
    catch { toast('Could not create the key. Check your internet connection and try again.', 'error') }
    finally { setBusy(false) }
  }
  return <details className="mt-4 rounded-2xl border border-line p-3" open={!!key || undefined}>
    <summary className="cursor-pointer text-sm font-bold">Automatic sync</summary>
    <p className="mt-2 text-[13px] text-muted">{!existing ? 'Let your iPhone sync by itself when you open an app you use often, without opening Winner or Shortcuts.'
      : existing.last_used_at ? `Set up. Last automatic sync ${timeAgo(existing.last_used_at)}.` : 'Key created. No automatic sync received yet.'}</p>
    <ol className="mt-3 space-y-3 text-sm">
      <li><strong>1. Add the shortcut again</strong><span className="mt-0.5 block text-muted">{installHref ? 'Open it and leave the setup screen open: it asks for your key.' : 'Copy the install link and paste it in Safari. Shortcuts asks for your key: leave that screen open.'} Release {APPLE_SHORTCUT_RELEASE}. Choose Replace if asked.</span>
        {installHref
          ? <a href={installHref} className="mt-2 inline-flex items-center gap-1 font-semibold text-brand"><ArrowUpRight className="size-4" />Add Winner shortcut</a>
          : <button type="button" onClick={copyInstallLink} className="mt-2 inline-flex items-center gap-1 font-semibold text-brand"><Copy className="size-4" />Copy install link</button>}
        {fileLink && <p className="mt-2 select-all break-all rounded-xl bg-surface p-3 text-xs">{fileLink}</p>}
      </li>
      <li><strong>2. Come back here and copy your key</strong><span className="mt-0.5 block text-muted">Paste it in Shortcuts, then tap Add Shortcut. If Shortcuts did not ask, open the shortcut and paste the key in the first Text box.</span>
        {key ? <>
          <p className="mt-2 select-all break-all rounded-xl bg-surface p-3 font-mono text-xs">{key}</p>
          <Button icon={Copy} className="mt-2 w-full" onClick={() => void copy(key, 'Key copied. Paste it in Shortcuts.')}>Copy key</Button>
          <p className="mt-1 text-xs text-muted">Shown only now. If you lose it, create a new one.</p>
        </> : <Button variant={existing ? 'secondary' : 'primary'} icon={KeyRound} loading={busy} className="mt-2 w-full" onClick={() => void create()}>{existing ? 'Create a new key' : 'Create key'}</Button>}
      </li>
      <li><strong>3. Run it once by hand</strong><span className="mt-0.5 block text-muted">After walking a bit today, tap Winner for Life sync in Shortcuts and allow Health access. Then check that Last automatic sync above updates. If it does not, tap Sync now to see the error.</span></li>
      <li><strong>4. Create the automation</strong><span className="mt-0.5 block text-muted">Shortcuts, Automation, +, App. Choose apps you open often (Winner too, if it is in the list), Is Opened, Run Immediately. Pick Winner for Life sync and turn off Notify When Run. iOS cannot read Health while your iPhone is locked, so an app trigger works better than a time of day.</span></li>
    </ol>
    <p className="mt-3 text-xs text-muted">Anyone with this shortcut can send activity to your account: do not share it after adding it. Creating a new key stops the old one.</p>
  </details>
}
