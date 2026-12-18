import { describe, expect, it, vi } from 'vitest'

vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({}) }))
import { stepTextSize, TEXT_SIZES } from './textSize'

describe('stepTextSize', () => {
  it('moves to the next size up or down the list', () => {
    expect(stepTextSize(130, -1)).toBe(120)
    expect(stepTextSize(130, 1)).toBe(150)
    expect(stepTextSize(100, 1)).toBe(110)
  })

  it('handles a phone size that is not on the list', () => {
    expect(stepTextSize(115, -1)).toBe(110)
    expect(stepTextSize(115, 1)).toBe(120)
    expect(stepTextSize(85, -1)).toBe(80)
  })

  it('stops at both ends', () => {
    expect(stepTextSize(TEXT_SIZES[0], -1)).toBe(TEXT_SIZES[0])
    expect(stepTextSize(TEXT_SIZES.at(-1)!, 1)).toBe(TEXT_SIZES.at(-1))
  })
})
