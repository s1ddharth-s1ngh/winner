/** The shared shortcut is a public, credential-free template, configured on its first run. */
export const APPLE_SHORTCUT_NAME = 'Winner for Life sync'

/** Bundled, signed file keeps installation available without a separately published iCloud link. */
export const APPLE_SHORTCUT_RELEASE = 5
export const APPLE_SHORTCUT_DOWNLOAD = `${import.meta.env.BASE_URL}shortcuts/Winner%20for%20Life%20sync.shortcut?v=${APPLE_SHORTCUT_RELEASE}`

export function appleShortcutInstallUrl(value: string | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value.trim())
    // Only an Apple share link, never an editor link or an arbitrary third-party installer.
    if (url.origin !== 'https://www.icloud.com' || !/^\/shortcuts\/[a-f0-9]{32}\/?$/i.test(url.pathname) || url.search || url.hash) return null
    return url.href
  } catch { return null }
}

export interface AppleShortcutConfiguration {
  version: 1
  endpoint: string
  token: string
  timezone: string
}

/** Home Screen web app: an https x-callback from Shortcuts would open Safari, not this app. */
export const isStandalone = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true

/** `callbacks: false` (Home Screen app) leaves Shortcuts alone after the run instead of jumping to Safari. */
export function appleShortcutRunUrl(returnUrl: string, configuration?: AppleShortcutConfiguration, callbacks = true): string {
  const back = new URL(returnUrl)
  if (!['https:', 'http:'].includes(back.protocol)) throw new Error('Open Winner in your browser to connect Apple Health.')
  // Never forward invite, login, callback output or other URL parameters to Shortcuts.
  back.search = ''
  back.hash = ''
  const url = new URL('shortcuts://x-callback-url/run-shortcut')
  url.searchParams.set('name', APPLE_SHORTCUT_NAME)
  for (const [key, state] of callbacks ? [['x-success', 'returned'], ['x-cancel', 'cancelled'], ['x-error', 'error']] : []) {
    back.searchParams.set('healthReturn', state)
    url.searchParams.set(key, back.href)
  }
  if (configuration) {
    const endpoint = new URL(configuration.endpoint)
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || !endpoint.pathname.endsWith('/functions/v1/ingest-health')) throw new Error('Apple Health setup is unavailable. Please try again later.')
    if (configuration.version !== 1 || !/^wfl_[a-f0-9]{64}$/.test(configuration.token)) throw new Error('Could not prepare your connection. Please try again.')
    new Intl.DateTimeFormat('en', { timeZone: configuration.timezone })
    url.searchParams.set('input', 'text')
    url.searchParams.set('text', JSON.stringify(configuration))
  }
  // URLSearchParams serializes spaces as '+' for HTML forms. Apple's custom URL
  // handler uses percent decoding, so '+' becomes part of the shortcut's name.
  // Literal plus signs are already %2B and are intentionally left untouched.
  return url.href.replace(/\+/g, '%20')
}

/** 'add': install the shortcut first. 'connect': it was added, now try the connection. */
export type AppleSetup = { step: 'add' } | { step: 'connect' } | { step: 'waiting'; tokenId: string }
const storageKey = (userId: string) => `wfl:health:setup:${userId}`

/**
 * A Home Screen web app has no way back from the file preview that iOS shows for a
 * navigation to the .shortcut file. Fetch it ahead of the tap so the share sheet
 * (which has its own Close button) can be opened inside the tap, as iOS requires.
 */
export async function loadShortcutFile(url: string): Promise<File | null> {
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    const blob = await response.blob()
    return new File([blob], `${APPLE_SHORTCUT_NAME}.shortcut`, { type: blob.type || 'application/octet-stream' })
  } catch { return null }
}

/** Browser tab: plain navigation keeps the page. Home Screen app: share sheet, else a new window. */
export function openShortcutFile(url: string, file: File | null, standalone = isStandalone()) {
  if (!standalone) { window.location.href = url; return }
  const fallback = () => { if (!window.open(url, '_blank')) window.location.href = url }
  if (file && navigator.canShare?.({ files: [file] })) {
    // Closing the sheet rejects with AbortError: nothing else to do then.
    navigator.share({ files: [file] }).catch((error: unknown) => { if ((error as Error)?.name !== 'AbortError') fallback() })
  } else fallback()
}

/** Resume after iOS unloads the web app. No credentials are persisted in the browser. */
export function readAppleSetup(userId: string): AppleSetup | null {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(userId)) ?? 'null')
    if (value?.step === 'add') return { step: 'add' }
    if (value?.step === 'connect') return { step: 'connect' }
    if (value?.step === 'waiting' && typeof value.tokenId === 'string' && value.tokenId) return { step: 'waiting', tokenId: value.tokenId }
  } catch { /* Start again when storage is unavailable or corrupt. */ }
  return null
}

export function saveAppleSetup(userId: string, value: AppleSetup | null) {
  try {
    if (value) localStorage.setItem(storageKey(userId), JSON.stringify(value))
    else localStorage.removeItem(storageKey(userId))
  } catch { /* The current page still works without storage. */ }
}

/** 'testing': the owner says the iPhone automation exists, not yet proven. 'on': a receipt arrived while watching. */
export type AutoSyncMode = 'testing' | 'on'
const autoKey = (userId: string) => `wfl:health:auto:${userId}`

export function readAutoSync(userId: string): AutoSyncMode | null {
  try {
    const value = localStorage.getItem(autoKey(userId))
    return value === 'testing' || value === 'on' ? value : null
  } catch { return null }
}

export function saveAutoSync(userId: string, mode: AutoSyncMode | null) {
  try {
    if (mode) localStorage.setItem(autoKey(userId), mode)
    else localStorage.removeItem(autoKey(userId))
  } catch { /* The current page still works without storage. */ }
}

/**
 * True when a server receipt is at least as new as `sinceMs`. The tolerance covers
 * phone/server clock skew and an automation that finished before the app looked.
 */
export function receiptSince(tokens: { last_used_at: string | null }[], sinceMs: number, skewMs = 15_000): boolean {
  return tokens.some((token) => token.last_used_at !== null && Date.parse(token.last_used_at) >= sinceMs - skewMs)
}

/** Callback flags describe navigation, never proof that any Health data was received. */
export function consumeAppleHealthReturn(): 'returned' | 'cancelled' | 'error' | null {
  const url = new URL(window.location.href)
  const state = url.searchParams.get('healthReturn')
  if (!['returned', 'cancelled', 'error'].includes(state ?? '')) return null
  for (const key of ['healthReturn', 'result', 'errorMessage', 'errorCode']) url.searchParams.delete(key)
  window.history.replaceState(window.history.state, '', url.href)
  return state as 'returned' | 'cancelled' | 'error'
}
