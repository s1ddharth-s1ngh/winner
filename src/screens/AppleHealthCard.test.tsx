import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ApiToken } from '../domain/types'

const live = vi.hoisted(() => ({ tokens: [] as ApiToken[] }))
vi.mock('../app/hooks', () => ({ useLive: () => ({ data: live.tokens, loading: false, error: null }) }))
vi.mock('../app/session', () => ({ useSession: () => ({ user: { id: 'u1' }, profile: { timezone: 'Europe/Rome' } }) }))
vi.mock('../components/toast', () => ({ useToast: () => () => {} }))
vi.mock('../data/repo', () => ({ repo: { kind: 'supabase' } }))
vi.mock('../native/health', () => ({ isIOS: () => true }))

async function render({ standalone, tokens = [] }: { standalone: boolean; tokens?: ApiToken[] }) {
  vi.resetModules()
  live.tokens = tokens
  vi.stubGlobal('navigator', { standalone })
  vi.stubGlobal('window', { matchMedia: () => ({ matches: standalone }), location: { origin: 'https://winner.test', href: 'https://winner.test/' } })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  const { default: Card } = await import('./AppleHealthCard')
  return renderToStaticMarkup(<Card />)
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('Apple Health card', () => {
  it('offers the personal install link and the automation steps from the start', async () => {
    for (const standalone of [true, false]) {
      const html = await render({ standalone })
      expect(html).toContain('Set up Apple Health')
      expect(html).toContain('Create install link')
      expect(html).toContain('href="shortcuts://"')
      expect(html).toContain('Sync now')
      // A Home Screen app must never link to a .shortcut file: iOS shows a black preview with no exit.
      expect(html).not.toMatch(/href="[^"]*\.shortcut/)
      expect(html).not.toContain('Try connection')
    }
  })
  it('keeps Sync now first and automatic sync folded once data arrives', async () => {
    const html = await render({ standalone: true, tokens: [{ id: 't', label: 'Apple Health', created_at: '2026-12-19T10:00:00Z', last_used_at: '2026-12-19T11:00:00Z' }] })
    expect(html).toContain('Connected')
    expect(html.indexOf('Sync now')).toBeLessThan(html.indexOf('Automatic sync'))
    expect(html).not.toContain('Set up Apple Health')
  })
})
