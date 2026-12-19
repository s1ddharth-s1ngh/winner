import { KEY_PLACEHOLDER, TEMPLATE } from './template.ts'

/** Same label as APPLE_AUTOMATION_LABEL in src/native/appleHealth.ts: only these keys get a personal file. */
export const AUTOMATION_LABEL = 'Apple Health automatic'

/** The unsigned shortcut with this key filled in, or null for anything that is not a well-formed key (it goes into XML). */
export function personalShortcut(key: string): string | null {
  if (!/^wfl_[0-9a-f]{64}$/.test(key)) return null
  return TEMPLATE.replace(KEY_PLACEHOLDER, key)
}
