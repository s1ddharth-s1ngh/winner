import { Copy, Heart, KeyRound, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLive } from '../app/hooks'
import { useSession } from '../app/session'
import { Button, Card, Chip, Field } from '../components/ui'
import { useToast } from '../components/toast'
import { repo } from '../data/repo'
import { timeAgo } from '../lib/dates'
import { latestAppleSync, saveHealthPreferences, useAppleShortcut, validSyncTimes, type HealthPreferences } from '../native/appleHealth'
import { isIOS } from '../native/health'

export default function AppleHealthCard({ prefs, onPrefs }: { prefs: HealthPreferences; onPrefs: (next: HealthPreferences) => void }) {
  const { user, profile } = useSession()
  const toast = useToast()
  const [version, setVersion] = useState(0)
  const tokens = useLive(() => repo.listTokens(), [user.id, version])
  const metrics = useLive(() => repo.listHealthMetrics(), [user.id, version])
  const [fresh, setFresh] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [morning, setMorning] = useState(prefs.morning)
  const [evening, setEvening] = useState(prefs.evening)
  const [consent, setConsent] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const sync = useAppleShortcut((message, failed) => {
    toast(message, failed ? 'error' : undefined)
    setVersion((v) => v + 1)
  })
  const ready = repo.kind === 'supabase'
  const endpoint = ready ? `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ingest-health` : null
  const last = latestAppleSync(tokens.data ?? [])
  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone
  const dirtyTimes = morning !== prefs.morning || evening !== prefs.evening

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try { await action(); setVersion((v) => v + 1) }
    catch (e) { toast((e as Error).message, 'error') }
    finally { setBusy(false) }
  }
  const copy = async (value: string) => {
    try { await navigator.clipboard.writeText(value); toast('Copied') }
    catch { toast('Copy unavailable. Select the text and copy it manually.', 'error') }
  }
  const persist = (next: HealthPreferences) => {
    try { saveHealthPreferences(user.id, next); onPrefs(next); toast('Preferences saved on this device') }
    catch (e) { toast((e as Error).message, 'error') }
  }

  return <Card className="p-4">
    <div className="flex items-start gap-3">
      <span className="rounded-2xl bg-sleep-soft p-3 text-sleep-strong"><Heart className="size-5" /></span>
      <div className="min-w-0 flex-1">
        <h3 className="font-bold">Apple Health</h3>
        <p className="text-[13px] text-muted">Your iPhone, connected through Shortcuts.</p>
      </div>
    </div>
    <div className="mt-3" role="status"><Chip tone={last ? 'steps' : 'brand'}>{last ? 'Data received' : tokens.data?.length ? 'Waiting for first sync' : 'Not connected'}</Chip></div>
    <p className="mt-3 text-[13px] text-muted">Apple Health cannot connect directly to a website. Set up a shortcut once to send the measurements you choose. When you open Winner, it loads the latest data received; tap Sync now to read Health again.</p>
    {!ready && <p className="mt-3 rounded-2xl bg-surface-2 p-3 text-sm">You are using the local demo. A connected server is required to receive Apple Health data. You can explore the setup below.</p>}
    {tokens.error && <p role="alert" className="mt-3 text-sm text-danger">Could not load the connection. {tokens.error} <button className="underline" onClick={() => setVersion((v) => v + 1)}>Retry</button></p>}
    {last && <p className="mt-3 text-xs text-muted">Last received {timeAgo(last)} · {new Date(last).toLocaleString()}</p>}
    {last && now - Date.parse(last) > 24 * 60 * 60_000 && <p className="mt-2 text-sm text-muted">No sync in the last 24 hours. Check your automations or sync now with your iPhone unlocked.</p>}

    <details className="mt-4 rounded-2xl border border-line p-3" open={!last}>
      <summary className="cursor-pointer text-sm font-bold">Connect your iPhone</summary>
      <div className="mt-4 space-y-5 text-[13px]">
        <section>
          <h4 className="font-bold">1. Add Winner to your Home Screen</h4>
          <p className="mt-1 text-muted">{installed ? 'You are already using the installed web app.' : 'Open Winner in Safari, tap Share, then Add to Home Screen. Open it from its new icon and sign in.'}</p>
        </section>
        <section>
          <h4 className="font-bold">2. Create your private connection</h4>
          <p className="mt-1 text-muted">Steps, stairs and sleep follow your existing group sharing settings. Optional measurements below stay private. The shortcut can only send data; its key cannot read your account.</p>
          <label className="mt-3 flex items-start gap-2">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-brand" />
            <span>I want to send my selected Apple Health data to my Winner account.</span>
          </label>
          <Button icon={KeyRound} disabled={!ready || !consent || !!tokens.error || tokens.loading || !!fresh} loading={busy} className="mt-3 w-full" onClick={() => void run(async () => {
            setFresh(await repo.createToken(`Apple Health ${new Date().toLocaleDateString('en-GB')}`))
          })}>{tokens.data?.length ? 'Create another connection key' : 'Create connection key'}</Button>
          {fresh && <div className="mt-3 rounded-2xl bg-star-soft p-3">
            <p className="font-bold text-star-strong">Copy this key now. It is shown only here, until you leave.</p>
            <code className="mt-2 block select-all break-all text-xs">{fresh}</code>
            <Button variant="secondary" icon={Copy} className="mt-2 w-full" onClick={() => void copy(fresh)}>Copy connection key</Button>
          </div>}
          {endpoint && <div className="mt-3">
            <p className="font-semibold">Server address</p>
            <code className="mt-1 block select-all break-all text-xs">{endpoint}</code>
            <Button variant="secondary" icon={Copy} className="mt-2 w-full" onClick={() => void copy(endpoint)}>Copy server address</Button>
          </div>}
        </section>
        <section>
          <h4 className="font-bold">3. Build your shortcut</h4>
          <p className="mt-1 text-muted">In Apple Shortcuts, create a shortcut named exactly <strong>Winner for Life sync</strong>. Follow the instructions below. Allow Health access only for the measurements you want to share.</p>
          <ShortcutInstructions timezone={profile.timezone} />
          {isIOS() && <a href="shortcuts://create-shortcut" className="mt-3 inline-block font-semibold text-brand underline">Open the shortcut editor</a>}
        </section>
        <section>
          <h4 className="font-bold">4. Test the connection</h4>
          <p className="mt-1 text-muted">Run the shortcut with your iPhone unlocked and accept the Health and network permissions. Return here: the status changes only when the server has received your data.</p>
        </section>
      </div>
    </details>

    <div className="mt-4 flex flex-wrap gap-2">
      <Button icon={RefreshCw} loading={sync.busy} disabled={!ready || !isIOS() || !tokens.data?.length || !!tokens.error} onClick={() => sync.run(tokens.data ?? [])} className="flex-1">Sync now</Button>
      <Button variant="secondary" disabled={busy} onClick={() => setVersion((v) => v + 1)}>Check status</Button>
    </div>
    {sync.busy && <p role="status" className="mt-2 text-xs text-muted">Run the shortcut, then return here. Waiting for a server receipt…</p>}
    {!isIOS() && <p className="mt-2 text-xs text-muted">Open Winner on your iPhone to run the shortcut.</p>}

    <details className="mt-4 rounded-2xl border border-line p-3">
      <summary className="cursor-pointer text-sm font-bold">Sync twice a day</summary>
      <p className="mt-3 text-[13px] text-muted">Choose two times when you usually use your phone. These are saved on this device as your setup plan; create matching automations in Shortcuts.</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Field label="First sync" type="time" value={morning} onChange={(e) => setMorning(e.target.value)} />
        <Field label="Second sync" type="time" value={evening} onChange={(e) => setEvening(e.target.value)} />
      </div>
      <p className="mt-2 text-xs text-muted">Automations use your iPhone’s local time. Profile timezone: {profile.timezone}.</p>
      <Button variant="secondary" className="mt-3 w-full" disabled={!dirtyTimes || !validSyncTimes(morning, evening)} onClick={() => persist({ ...prefs, morning, evening, automationConfirmed: false })}>Save preferred times</Button>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-[13px] text-muted">
        <li>In Shortcuts, add a Time of Day automation for {prefs.morning}, every day.</li>
        <li>Select Run Shortcut → Winner for Life sync. Choose Run Immediately (or turn off Ask Before Running).</li>
        <li>Create another daily automation for {prefs.evening} with the same shortcut.</li>
        <li>Run a test. Health data can be unavailable while the phone is locked. If a run fails, unlock and tap Sync now.</li>
      </ol>
      <label className="mt-4 flex items-start gap-2 text-[13px]">
        <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand" checked={prefs.automationConfirmed} disabled={!ready || !last || dirtyTimes} onChange={(e) => persist({ ...prefs, automationConfirmed: e.target.checked })} />
        <span>I have created both automations in Shortcuts.</span>
      </label>
      <p className="mt-2 text-xs text-muted">{prefs.automationConfirmed ? 'Marked as configured by you. Winner cannot verify or change iOS automations.' : 'Automations have not been confirmed. Saving times here does not activate them.'}</p>
    </details>

    <details className="mt-4 rounded-2xl border border-line p-3">
      <summary className="cursor-pointer text-sm font-bold">Your optional measurements</summary>
      <p className="mt-3 text-[13px] text-muted">Distance, active calories, exercise minutes, resting heart rate and weight. Add only the fields you want in your shortcut. These are private and do not affect rankings.</p>
      {metrics.error ? <p role="alert" className="mt-2 text-sm text-danger">Could not load measurements. Try Check status.</p> : metrics.loading ? <p className="mt-2 text-sm text-muted">Loading…</p> : !metrics.data?.length ? <p className="mt-2 text-sm text-muted">No optional measurements received yet.</p> : <>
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
          if (confirm('Delete all optional measurements? Remove their fields from your shortcut to stop future uploads. Steps, stairs and sleep are kept.')) void run(async () => { await repo.deleteHealthMetrics(); toast('Optional measurements deleted') })
        }}>Delete optional measurements</Button>
      </>}
    </details>

    {!!tokens.data?.length && <details className="mt-4 rounded-2xl border border-line p-3">
      <summary className="cursor-pointer text-sm font-bold">Manage connections</summary>
      <p className="mt-2 text-xs text-muted">Revoke a key to stop its future uploads. Also delete the matching automations in Shortcuts. Previously received data stays.</p>
      {tokens.data.map((token) => <div key={token.id} className="mt-3 flex items-center gap-2">
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{token.label}</p><p className="text-xs text-muted">{token.last_used_at ? `Last received ${timeAgo(token.last_used_at)}` : 'No data received yet'}</p></div>
        <Button variant="secondary" disabled={busy || sync.busy} aria-label={`Revoke ${token.label}`} onClick={() => {
          if (confirm(`Revoke ${token.label}? Its shortcut will stop syncing.`)) void run(async () => { await repo.revokeToken(token.id); setFresh(null); toast('Connection revoked') })
        }}>Revoke</Button>
      </div>)}
    </details>}
  </Card>
}

function ShortcutInstructions({ timezone }: { timezone: string }) {
  return <details className="mt-3 rounded-xl bg-surface-2 p-3">
    <summary className="cursor-pointer font-semibold">Show the shortcut instructions</summary>
    <div className="mt-3 space-y-3 text-muted">
      <p>Use a Dictionary for each day. Format its date as <code>yyyy-MM-dd</code>. Send today and yesterday separately on every run so the next morning completes yesterday’s totals. Your iPhone timezone should match {timezone}.</p>
      <ol className="list-decimal space-y-2 pl-5">
        <li>Add Find Health Samples for Steps, from the start of that day up to the start of the next day (or now for today). Select one consistent source, such as your Apple Watch or iPhone, to avoid adding overlapping measurements from multiple devices.</li>
        <li>Use Calculate Statistics → Sum on their numeric values. Add <code>steps</code> to the Dictionary only when samples exist. Repeat for Flights Climbed → <code>flights</code>.</li>
        <li>Add <code>date</code> to the Dictionary. Never use zero to represent missing permissions or absent samples.</li>
        <li>Add Get Contents of URL with the server address above. Method: POST. Header: <code>Authorization</code> with value <code>Bearer YOUR_CONNECTION_KEY</code>. Request body: JSON, using the Dictionary fields.</li>
        <li>Show the response for your first test. A successful response contains <code>ok: true</code>. A <code>skipped</code> field means a manual entry was kept. On failure, keep the same date and rerun later.</li>
      </ol>
      <p><strong>Sleep, optional:</strong> choose one source and one main overnight sleep session ending on that date. Exclude Awake and In Bed. Send its first asleep start as <code>sleep_start</code>, last asleep end as <code>sleep_end</code> (ISO 8601 with timezone), and the sum of non-overlapping asleep stage durations in minutes as <code>sleep_minutes</code>. Do not add duplicate Asleep totals to Core/Deep/REM stages. Omit all sleep fields if no session exists. Do not include naps in that session.</p>
      <p><strong>Other optional fields:</strong> daily sums for <code>distance_km</code> (Walking + Running Distance, km), <code>active_energy_kcal</code> (Active Energy, kcal), <code>exercise_minutes</code> (Exercise Time, min); the latest sample for <code>resting_heart_rate_bpm</code> (count/min) and <code>weight_kg</code> (kg), dated on the sample’s day. Convert units before sending. Use one source per measurement and omit missing fields.</p>
      <p>Compare your first totals with Health. Summing raw samples from multiple devices does not reproduce Health’s source prioritisation. To change permissions, open the shortcut’s Privacy settings or Health’s sharing settings.</p>
    </div>
  </details>
}
