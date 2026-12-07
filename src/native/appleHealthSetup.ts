/** The shared shortcut is a public, credential-free template, configured on its first run. */
export const APPLE_SHORTCUT_NAME = 'Winner for Life sync'

/** Bundled, signed file keeps installation available without a separately published iCloud link. */
export const APPLE_SHORTCUT_RELEASE = 2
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

export function appleShortcutRunUrl(returnUrl: string, configuration?: AppleShortcutConfiguration): string {
  const back = new URL(returnUrl)
  if (!['https:', 'http:'].includes(back.protocol)) throw new Error('Open Winner in your browser to connect Apple Health.')
  // Never forward invite, login, callback output or other URL parameters to Shortcuts.
  back.search = ''
  back.hash = ''
  const url = new URL('shortcuts://x-callback-url/run-shortcut')
  url.searchParams.set('name', APPLE_SHORTCUT_NAME)
  for (const [key, state] of [['x-success', 'returned'], ['x-cancel', 'cancelled'], ['x-error', 'error']]) {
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

export type AppleSetup = { step: 'connect' } | { step: 'waiting'; tokenId: string }
const storageKey = (userId: string) => `wfl:health:setup:${userId}`

/** Resume after iOS unloads the web app. No credentials are persisted in the browser. */
export function readAppleSetup(userId: string): AppleSetup | null {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(userId)) ?? 'null')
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

/** Callback flags describe navigation, never proof that any Health data was received. */
export function consumeAppleHealthReturn(): 'returned' | 'cancelled' | 'error' | null {
  const url = new URL(window.location.href)
  const state = url.searchParams.get('healthReturn')
  if (!['returned', 'cancelled', 'error'].includes(state ?? '')) return null
  for (const key of ['healthReturn', 'result', 'errorMessage', 'errorCode']) url.searchParams.delete(key)
  window.history.replaceState(window.history.state, '', url.href)
  return state as 'returned' | 'cancelled' | 'error'
}
