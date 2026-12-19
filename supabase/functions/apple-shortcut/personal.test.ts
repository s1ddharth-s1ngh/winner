import { describe, expect, it } from 'vitest'
import { personalShortcut } from './personal'
import { KEY_PLACEHOLDER } from './template'

describe('personal Apple shortcut', () => {
  it('fills in a well-formed key exactly once and asks no question', () => {
    const key = `wfl_${'c'.repeat(64)}`
    const plist = personalShortcut(key)!
    expect(plist.split(key)).toHaveLength(2)
    expect(plist).not.toContain(KEY_PLACEHOLDER)
    expect(plist).toMatch(/<key>WFWorkflowImportQuestions<\/key>\s*<array\/>/)
  })
  it('refuses anything that could change the XML', () => {
    for (const key of ['', `wfl_${'c'.repeat(63)}`, `wfl_${'C'.repeat(64)}`, `wfl_${'c'.repeat(64)}</string>`, ` wfl_${'c'.repeat(64)}`]) {
      expect(personalShortcut(key)).toBeNull()
    }
  })
})
