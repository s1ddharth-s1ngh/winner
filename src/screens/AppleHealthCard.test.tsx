import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../app/hooks', () => ({ useLive: () => ({ data: [], loading: false, error: null }) }))
vi.mock('../app/session', () => ({ useSession: () => ({ user: { id: 'u1' }, profile: { timezone: 'Europe/Rome' } }) }))
vi.mock('../components/toast', () => ({ useToast: () => () => {} }))
vi.mock('../data/repo', () => ({ repo: { kind: 'supabase' } }))
vi.mock('../native/health', () => ({ isIOS: () => true }))

const icloud = `https://www.icloud.com/shortcuts/${'a'.repeat(32)}`

async function render({ standalone, shared }: { standalone: boolean; shared?: string }) {
  vi.resetModules()
  vi.stubEnv('VITE_APPLE_HEALTH_SHORTCUT_URL', shared ?? '')
  vi.stubGlobal('navigator', { standalone })
  vi.stubGlobal('window', { matchMedia: () => ({ matches: standalone }), location: { origin: 'https://winner.test', href: 'https://winner.test/' } })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  const { default: Card } = await import('./AppleHealthCard')
  return renderToStaticMarkup(<Card />)
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('Apple Health card install step', () => {
  it('Home Screen app without an iCloud link offers to copy the address, never a link to the file', async () => {
    const html = await render({ standalone: true })
    expect(html).toContain('Copy install link')
    expect(html).not.toMatch(/href="[^"]*\.shortcut/)
    expect(html).not.toContain('Add Winner shortcut')
  })
  it('Home Screen app with an iCloud link gets a real link to it', async () => {
    const html = await render({ standalone: true, shared: icloud })
    expect(html).toContain(`<a href="${icloud}"`)
    expect(html).not.toContain('Copy install link')
  })
  it('Safari tab without an iCloud link downloads the signed file with a plain link', async () => {
    const html = await render({ standalone: false })
    expect(html).toMatch(/<a href="\/shortcuts\/Winner%20for%20Life%20sync\.shortcut\?v=\d+"/)
  })
})
