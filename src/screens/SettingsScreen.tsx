import {
  ArrowLeft,
  KeyRound,
  LogOut,
  MonitorSmartphone,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react'
import { App } from '@capacitor/app'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useLive } from '../app/hooks'
import { usePrefs } from '../app/inbox'
import { useSession } from '../app/session'
import { useTheme, type ThemePref } from '../app/theme'
import { Button, Card, Chip, Field, IconButton, PageHeader, SectionTitle, Segmented, cx, rise } from '../components/ui'
import { useToast } from '../components/toast'
import { SleepGoalFields } from '../components/SleepGoalFields'
import { sleepGoals, validateSleepGoals } from '../domain/sleepGoals'
import { TimezoneSelect } from '../components/TimezoneSelect'
import { APP } from '../config/app'
import { repo } from '../data/repo'
import { timeAgo } from '../lib/dates'
import { formatNumber } from '../lib/format'
import { backgroundUploadWanted, connectHealth, disableBackgroundUpload, enableBackgroundUpload, healthStatus, isAndroidApp, isIOS, lastHealthSync, openHealthSettings, syncHealth } from '../native/health'
import { closedAppPush, disableNotifications, enableNotifications, notificationsSupported } from '../native/pushNotifications'
import { noStepCounter, StepCounter, type StepCounterState } from '../native/stepCounter'
import { stepTextSize, TEXT_SIZES, TextSize, type TextSizeState } from '../native/textSize'
import AppleHealthCard from './AppleHealthCard'
import { readHealthPreferences, saveHealthPreferences, type HealthDevice } from '../native/appleHealth'
import { CustomizeFields } from './ProfileScreen'
import ScoringSheet from './sheets/ScoringSheet'

export default function SettingsScreen() {
  const { refresh } = useSession()
  const [rules, setRules] = useState(false)
  return (
    <div className="animate-fade-in">
      <div className="safe-top px-4 pt-3">
        <Link to="/profile">
          <IconButton icon={ArrowLeft} label="Back" />
        </Link>
      </div>
      <PageHeader title="Settings" />
      <div className="px-4">
        <ProfileSection onSaved={refresh} />
        <Appearance />
        <DataSources />
        <Notifications />
        {repo.demo && <DemoTools />}

        <SectionTitle>About</SectionTitle>
        <Card className="divide-y divide-line">
          <Row title="How scoring works" onClick={() => setRules(true)} />
          <Row title={APP.name} text={`Version ${__APP_VERSION__} · ${repo.kind === 'local' ? 'demo mode' : 'connected'}`} />
        </Card>

        <Button variant="secondary" icon={LogOut} onClick={() => void disableNotifications().finally(() => repo.signOut())} className="mt-6 w-full">
          Sign out
        </Button>
      </div>
      <ScoringSheet open={rules} onClose={() => setRules(false)} />
    </div>
  )
}

function Row({
  title,
  text,
  onClick,
  right,
}: {
  title: string
  text?: ReactNode
  onClick?: () => void
  right?: ReactNode
}) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">{title}</span>
        {text && <span className="block text-[13px] text-muted">{text}</span>}
      </span>
      {right}
    </>
  )
  return onClick ? (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 p-4 text-left transition active:bg-surface-2">
      {body}
    </button>
  ) : (
    <div className="flex items-center gap-3 p-4">{body}</div>
  )
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-7 w-12 shrink-0 rounded-full transition-colors duration-300',
        checked ? 'bg-brand' : 'bg-surface-3',
      )}
    >
      <span
        className={cx(
          'absolute top-0.5 left-0.5 size-6 rounded-full bg-white ring-1 ring-black/5 transition-transform duration-200 ease-out',
          checked && 'translate-x-5',
        )}
      />
    </button>
  )
}

function ProfileSection({ onSaved }: { onSaved: () => Promise<void> }) {
  const { profile } = useSession()
  const toast = useToast()
  const [username, setUsername] = useState(profile.username)
  const [timezone, setTimezone] = useState(profile.timezone)
  const goals = sleepGoals(profile)
  const [bedtime, setBedtime] = useState(goals.bedtime)
  const [hours, setHours] = useState(String(goals.minutes / 60))
  const [busy, setBusy] = useState(false)
  const dirty = username !== profile.username || timezone !== profile.timezone || bedtime !== goals.bedtime || Number(hours) * 60 !== goals.minutes

  const save = async () => {
    setBusy(true)
    try {
      const sleepInput = { bedtime_goal: bedtime, sleep_goal_minutes: Math.round(Number(hours) * 60) }
      validateSleepGoals(sleepInput)
      await repo.saveProfile({ username: username.trim(), timezone, ...sleepInput })
      await onSaved()
      toast('Profile saved')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <SectionTitle>Profile</SectionTitle>
      <Card className="animate-rise p-4">
        <CustomizeFields />
        <div className="mt-6 space-y-4">
          <Field label="Username" maxLength={20} value={username} onChange={(e) => setUsername(e.target.value)} />
          <TimezoneSelect value={timezone} onChange={setTimezone} />
          <SleepGoalFields bedtime={bedtime} hours={hours} onBedtime={setBedtime} onHours={setHours} />
          <p className="text-xs text-muted">Changing goals recalculates your past sleep scores, badges and rankings.</p>
        </div>
        {dirty && (
          <Button onClick={save} loading={busy} disabled={!username.trim()} className="mt-4 w-full">
            Save changes
          </Button>
        )}
      </Card>
    </>
  )
}

const THEMES: { value: ThemePref; label: ReactNode }[] = [
  { value: 'light', label: <><Sun className="size-4" /> Light</> },
  { value: 'system', label: <><MonitorSmartphone className="size-4" /> System</> },
  { value: 'dark', label: <><Moon className="size-4" /> Dark</> },
]

/** Android app only: the app's own text size, apart from the phone's (a very large phone setting can break the layout). */
function TextSizeCard() {
  const toast = useToast()
  const [size, setSize] = useState<TextSizeState | null>(null)
  useEffect(() => {
    void TextSize.get().then(setSize, () => {})
  }, [])
  if (!size) return null
  const change = (percent: number) =>
    void TextSize.set({ percent }).then((s) => {
      setSize(s)
      setTimeout(() => dispatchEvent(new Event('resize')), 50) // lets the layout re-measure
    }, (e) => toast((e as Error).message, 'error'))
  return (
    <Card className="animate-rise mt-3 p-4" style={rise(2)}>
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">Text size</span>
          <span className="block text-[13px] text-muted">{size.custom ? `${size.percent}% · phone is at ${size.system}%` : `Follows your phone · ${size.system}%`}</span>
        </span>
        <button type="button" aria-label="Smaller text" disabled={size.percent <= TEXT_SIZES[0]} onClick={() => change(stepTextSize(size.percent, -1))} className="grid size-11 place-items-center rounded-full bg-surface-2 text-[15px] font-bold disabled:opacity-40">A−</button>
        <button type="button" aria-label="Bigger text" disabled={size.percent >= TEXT_SIZES.at(-1)!} onClick={() => change(stepTextSize(size.percent, 1))} className="grid size-11 place-items-center rounded-full bg-surface-2 text-[19px] font-bold disabled:opacity-40">A+</button>
      </div>
      {size.custom && (
        <button type="button" onClick={() => change(0)} className="mt-3 text-[13px] font-semibold text-brand">Use the phone's text size</button>
      )}
    </Card>
  )
}

function Appearance() {
  const { pref, theme, setPref } = useTheme()
  return (
    <>
      <SectionTitle>Appearance</SectionTitle>
      <Card className="animate-rise p-4" style={rise(1)}>
        <div className="mb-4 flex items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">Theme</span>
            <span className="block text-[13px] text-muted">{pref === 'system' ? `Follows your device · now ${theme}` : `Always ${theme}`}</span>
          </span>
        </div>
        <Segmented value={pref} onChange={setPref} options={THEMES} />
      </Card>
      {isAndroidApp() && <TextSizeCard />}
    </>
  )
}

function DataSources() {
  const { user } = useSession()
  const toast = useToast()
  const [prefs, setPrefs] = useState(() => readHealthPreferences(user.id, isIOS() ? 'iphone' : isAndroidApp() ? 'android' : 'manual'))
  const choose = (device: HealthDevice) => {
    const next = { ...prefs, device }
    try { saveHealthPreferences(user.id, next); setPrefs(next) }
    catch { toast('Could not save your device preference', 'error') }
  }
  return (
    <>
      <SectionTitle>Data sources</SectionTitle>
      <p className="-mt-1 mb-3 px-1 text-[13px] text-muted">Sync automatically, enter data by hand, or both. Manual entries are never overwritten by a sync.</p>
      <div className="space-y-3">
        <Card className="p-4">
          <p className="mb-3 text-sm font-semibold">Which phone do you use?</p>
          <Segmented value={prefs.device} onChange={choose} options={[
            { value: 'iphone', label: 'iPhone' }, { value: 'android', label: 'Android' }, { value: 'manual', label: 'Manual' },
          ]} />
          <p className="mt-3 text-xs text-muted">This selects the setup guide on this device. Manage existing connections below to stop their uploads.</p>
        </Card>
        {prefs.device === 'iphone' && <AppleHealthCard key={user.id} />}
        {prefs.device === 'android' && <AndroidCard />}
        <GarminCard />
        <Card className="animate-rise" style={rise(4)}>
          <Row title="Manual entry" text="Always available from the + button." right={<Chip tone="steps">On</Chip>} />
        </Card>
      </div>
    </>
  )
}

const GARMIN_KEY_PAGE = 'https://connect.garmin.com/app/settings/personalApiToken'

function GarminCard() {
  const toast = useToast()
  const [version, setVersion] = useState(0)
  const link = useLive(() => repo.getGarmin(), [version])
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const connected = !!link.data

  const run = async (action: () => Promise<void>, done: string) => {
    setBusy(true)
    try {
      await action()
      setApiKey('')
      toast(done)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
      setVersion((v) => v + 1)
    }
  }
  const disconnect = () =>
    confirm('Disconnect Garmin? Your key is deleted from our server. Data already synced stays.') &&
    void run(() => repo.disconnectGarmin(), 'Garmin disconnected')

  return (
    <Card className="animate-rise p-4" style={rise(1)}>
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <p className="text-[15px] font-semibold">Garmin Connect</p>
          <p className="text-[13px] text-muted">Steps, floors, sleep and activities straight from your Garmin watch.</p>
        </div>
        {connected && <Chip tone="steps">Connected</Chip>}
      </div>

      {repo.kind === 'local' ? (
        <p className="mt-3 rounded-[18px] bg-surface-2 px-3.5 py-2.5 text-[13px] text-muted">Available once the server is connected.</p>
      ) : connected ? (
        <>
          <p className="mt-3 text-[13px] text-ink-2">
            Key ••••{link.data!.key_hint} · syncs automatically every few hours.
          </p>
          {link.data!.last_error && <p className="mt-2 text-[13px] text-danger">{link.data!.last_error}</p>}
          <div className="mt-4 flex items-center gap-2">
            <Button onClick={() => void run(() => repo.syncGarmin(), 'Garmin synced')} loading={busy} icon={RefreshCw} className="h-10 flex-1 text-sm">
              Sync now
            </Button>
            <Button variant="secondary" onClick={disconnect} disabled={busy} className="h-10 text-sm">
              Disconnect
            </Button>
          </div>
          {link.data!.last_sync_at && <p className="mt-2 text-xs text-faint">Last sync {timeAgo(link.data!.last_sync_at)}</p>}
        </>
      ) : (
        <>
          <ol className="mt-4 space-y-1.5 text-[13px] text-ink-2">
            {[
              <>
                Open the{' '}
                <a href={GARMIN_KEY_PAGE} target="_blank" rel="noreferrer" className="font-semibold text-brand underline">
                  Garmin Personal API Key page
                </a>{' '}
                and sign in.
              </>,
              'Tap Create Key, accept the terms, pick an expiry and copy the key.',
              'Paste it here. It is checked with Garmin, then stored encrypted on our server.',
            ].map((t, i) => (
              <li key={i} className="flex gap-2">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-steps-soft text-[11px] font-bold text-steps-strong">{i + 1}</span>
                <span>{t}</span>
              </li>
            ))}
          </ol>
          <Field
            label="Garmin API key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            icon={KeyRound}
            hint="Nobody can read it back, not even you. Delete it any time here or on Garmin Connect."
            className="mt-4"
          />
          <Button
            onClick={() => void run(() => repo.connectGarmin(apiKey), 'Garmin connected')}
            loading={busy}
            disabled={apiKey.trim().length < 8}
            className="mt-3 h-10 w-full text-sm"
          >
            Connect Garmin
          </Button>
        </>
      )}
    </Card>
  )
}

function AndroidCard() {
  const { user, profile } = useSession()
  const toast = useToast()
  const [connect, setConnect] = useState<Awaited<ReturnType<typeof healthStatus>> | null>(null)
  const [phone, setPhone] = useState<StepCounterState | null>(null)
  const [busy, setBusy] = useState(false)
  const native = isAndroidApp()

  useEffect(() => {
    if (!native) return
    const refresh = () => {
      void healthStatus().then(setConnect).catch(() => setConnect('unavailable'))
      void StepCounter.status().then(setPhone).catch(() => setPhone(noStepCounter))
    }
    refresh()
    const sub = App.addListener('resume', refresh) // back from the system settings or the Health Connect screen
    return () => void sub.then((s) => s.remove())
  }, [native])

  const counting = phone?.available === true && phone.permission === 'granted'
  const linked = connect === 'connected'

  const run = async (action: () => Promise<boolean | void>) => {
    setBusy(true)
    try {
      if ((await action()) === false) return // nothing changed (the system settings opened instead)
      const n = await syncHealth(user.id, profile.timezone, 30)
      toast(n ? `Synced ${n} updates` : 'Already up to date')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const allowSteps = async () => {
    if (phone?.permission === 'denied') { await StepCounter.openSettings(); return false } // Android no longer shows the dialog: only the system settings can change it
    const next = await StepCounter.requestPermission()
    setPhone(next)
    if (next.permission !== 'granted') throw new Error('Permission not granted')
  }
  const linkHealthConnect = async () => {
    if (!(await connectHealth())) throw new Error('Permission not granted')
    setConnect('connected')
  }

  const [wantsUpload, setWantsUpload] = useState(backgroundUploadWanted)
  const toggleUpload = (on: boolean) => {
    setWantsUpload(on)
    void (async () => {
      try {
        if (!on) await disableBackgroundUpload()
        else if (!(await enableBackgroundUpload())) toast('The server is not updated yet. It switches on by itself once it is.', 'error')
        setPhone(await StepCounter.status())
      } catch (e) {
        toast((e as Error).message, 'error')
      }
    })()
  }

  const last = lastHealthSync()
  return (
    <Card className="animate-rise p-4" style={rise(2)}>
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <p className="text-[15px] font-semibold">Android · this phone</p>
          <p className="text-[13px] text-muted">Counts your steps by itself, even when the app is closed. Health Connect adds sleep, floors and your watch or Garmin.</p>
        </div>
        {native && (counting || linked) && <Chip tone="steps">Connected</Chip>}
      </div>
      {native ? (
        <>
          <ul className="mt-3 space-y-1 text-[13px] text-ink-2">
            <li>Step counter: {!phone ? '…' : !phone.available ? 'this phone has none' : counting ? 'counting' : 'off'}</li>
            <li>Health Connect: {connect === 'unavailable' ? 'not installed (get “Health Connect by Android” on the Play Store)' : linked ? 'connected' : 'off'}</li>
          </ul>
          {counting && (
            <p className="mt-2 text-xs text-faint">
              {phone.lastReadAt
                ? `Sensor reading ${formatNumber(phone.counter)} steps since the phone started · read ${timeAgo(new Date(phone.lastReadAt).toISOString())}`
                : 'No sensor reading yet. Walk a few steps, then reopen this page.'}
            </p>
          )}
          {counting && (
            <div className="mt-3 flex items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold">Count in real time, even when closed</span>
                <span className="block text-xs text-muted">{phone.live ? 'On: a small notification stays while it counts, and new steps reach your friends within seconds.' : 'Off: steps are collected every ~15 minutes.'}</span>
              </span>
              <Toggle label="Count in real time" checked={phone.live} onChange={(on) => void StepCounter.setLive({ on }).then(setPhone, (e) => toast((e as Error).message, 'error'))} />
            </div>
          )}
          {counting && repo.kind === 'supabase' && (
            <div className="mt-3 flex items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold">Send steps when the app is closed</span>
                <span className="block text-xs text-muted">{!wantsUpload ? 'Off: steps are sent when you open the app.' : phone.upload ? 'On: your steps reach your friends every ~15 minutes.' : 'Waiting for the server to be updated.'}</span>
              </span>
              <Toggle label="Send steps when the app is closed" checked={wantsUpload} onChange={toggleUpload} />
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {phone?.available && !counting && (
              <Button onClick={() => void run(allowSteps)} loading={busy} className="h-10 flex-1 text-sm">
                {phone.permission === 'denied' ? 'Open settings to allow steps' : 'Allow step counting'}
              </Button>
            )}
            {connect !== null && connect !== 'unavailable' && !linked && (
              <Button variant={phone?.available && !counting ? 'secondary' : 'primary'} onClick={() => void run(linkHealthConnect)} loading={busy} className="h-10 flex-1 text-sm">
                Connect Health Connect
              </Button>
            )}
            {(counting || linked) && (
              <Button onClick={() => void run(async () => {})} loading={busy} icon={RefreshCw} className="h-10 flex-1 text-sm">
                Sync now
              </Button>
            )}
            {linked && (
              <Button variant="secondary" onClick={() => void openHealthSettings()} className="h-10 text-sm">
                Permissions
              </Button>
            )}
          </div>
        </>
      ) : (
        <p className="mt-3 rounded-[18px] bg-surface-2 px-3.5 py-2.5 text-[13px] text-muted">
          Install the {APP.name} Android app to count your steps automatically. It syncs every time you open it.
        </p>
      )}
      {native && last && <p className="mt-2 text-xs text-faint">Last sync {timeAgo(last)}</p>}
    </Card>
  )
}

function Notifications() {
  const [prefs, setPrefs] = usePrefs()
  const toast = useToast()
  const supported = notificationsSupported()
  const closed = closedAppPush()
  const [busy, setBusy] = useState(false)

  const toggleSystem = async (on: boolean) => {
    if (!on) {
      setPrefs({ ...prefs, system: false })
      return void disableNotifications()
    }
    setBusy(true)
    try {
      if (!(await enableNotifications())) return toast('Notifications are blocked for this app. Allow them in the phone settings.', 'error')
      setPrefs({ ...prefs, system: true })
      toast(closed ? 'Notifications on. Messages arrive even with the app closed.' : 'Notifications on.')
    } catch {
      // Permission given, but the server could not be reached: alerts still work while the app is open.
      setPrefs({ ...prefs, system: true })
      toast('Notifications on, but only while the app is open. Try again later for closed-app alerts.', 'error')
    } finally {
      setBusy(false)
    }
  }
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
  const standalone = matchMedia('(display-mode: standalone)').matches
  const hint = ios && !standalone
    ? 'On iPhone, add the app to the Home Screen first (Share → Add to Home Screen).'
    : closed
      ? 'Chat messages and mentions, even when the app is closed.'
      : 'Chat messages and mentions while the app is open or in the background.'

  return (
    <>
      <SectionTitle>Notifications</SectionTitle>
      <Card className="animate-rise divide-y divide-line">
        <Row title="Passed in today's steps" text="When a friend moves above you" right={<Toggle label="Steps overtakes" checked={prefs.steps} onChange={(v) => setPrefs({ ...prefs, steps: v })} />} />
        <Row title="Passed in the overall ranking" text="Steps + stairs + sleep + hobby + study stars" right={<Toggle label="Overall overtakes" checked={prefs.overall} onChange={(v) => setPrefs({ ...prefs, overall: v })} />} />
        {(supported || ios) && (
          <Row
            title="Phone notifications"
            text={hint}
            right={busy ? <span className="size-5 animate-spin rounded-full border-2 border-brand border-t-transparent" /> : supported && <Toggle label="Phone notifications" checked={prefs.system} onChange={(v) => void toggleSystem(v)} />}
          />
        )}
      </Card>
    </>
  )
}

function DemoTools() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  return (
    <>
      <SectionTitle>Demo</SectionTitle>
      <Card className="divide-y divide-line">
        <Row
          title="Fill my history"
          text="Adds 90 days of sample data (existing days are kept)."
          onClick={async () => {
            setBusy(true)
            await repo.demo!.fillMyHistory(90)
            setBusy(false)
            toast('Sample history added')
          }}
          right={busy ? <span className="size-5 animate-spin rounded-full border-2 border-brand border-t-transparent" /> : undefined}
        />
        <Row
          title="Reset demo"
          text="Deletes every local account and its data."
          onClick={() => confirm('Delete all local demo data on this device?') && repo.demo!.reset()}
        />
      </Card>
    </>
  )
}
