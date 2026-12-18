import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The hook part needs the app; only the saver is tested here.
vi.mock('../data/repo', () => ({ repo: {} }))
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'web' }, registerPlugin: () => ({}) }))
vi.mock('@capacitor/app', () => ({ App: {} }))
vi.mock('@capgo/capacitor-health', () => ({ Health: {} }))
import { createLiveSaver } from './liveSteps'

describe('createLiveSaver', () => {
  const read = vi.fn()
  const save = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-18T10:00:00Z'))
    read.mockReset().mockResolvedValue(null)
    save.mockReset().mockResolvedValue(undefined)
  })
  afterEach(() => vi.useRealTimers())

  it('saves the first reading right away', async () => {
    const push = createLiveSaver({ read, save })
    push('2026-12-18', 12)
    await vi.advanceTimersByTimeAsync(0)
    expect(save).toHaveBeenCalledWith('2026-12-18', 12)
  })

  it('keeps a walk to one save per window and still ends on the newest value', async () => {
    const push = createLiveSaver({ read, save, waitMs: 2000 })
    push('2026-12-18', 1)
    await vi.advanceTimersByTimeAsync(0)
    for (let steps = 2; steps <= 9; steps++) { push('2026-12-18', steps); await vi.advanceTimersByTimeAsync(100) }
    expect(save).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenLastCalledWith('2026-12-18', 9)
  })

  it('never lowers what is saved and skips an unchanged value', async () => {
    const push = createLiveSaver({ read, save, waitMs: 0 })
    read.mockResolvedValue(4305)
    push('2026-12-18', 87)
    await vi.advanceTimersByTimeAsync(0)
    read.mockResolvedValue(87)
    push('2026-12-18', 87)
    await vi.advanceTimersByTimeAsync(0)
    expect(save).not.toHaveBeenCalled()
    push('2026-12-18', 90)
    await vi.advanceTimersByTimeAsync(0)
    expect(save).toHaveBeenCalledWith('2026-12-18', 90)
  })

  it('reads the saved value again for every save, so a higher sync in between is respected', async () => {
    const push = createLiveSaver({ read, save, waitMs: 0 })
    push('2026-12-18', 50)
    await vi.advanceTimersByTimeAsync(0)
    read.mockResolvedValue(9000) // Health Connect wrote more meanwhile
    push('2026-12-18', 60)
    await vi.advanceTimersByTimeAsync(0)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('survives a failing save and keeps going', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const push = createLiveSaver({ read, save, waitMs: 0 })
    save.mockRejectedValueOnce(new Error('offline'))
    push('2026-12-18', 5)
    await vi.advanceTimersByTimeAsync(0)
    push('2026-12-18', 6)
    await vi.advanceTimersByTimeAsync(0)
    expect(save).toHaveBeenLastCalledWith('2026-12-18', 6)
  })
})
