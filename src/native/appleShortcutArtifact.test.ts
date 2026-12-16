import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { APPLE_SHORTCUT_DOWNLOAD, APPLE_SHORTCUT_RELEASE } from './appleHealthSetup'

describe('installable Apple Shortcut', () => {
  it('ships a signed file with the exact name used by Sync now', () => {
    const manifest = JSON.parse(readFileSync('assets/shortcuts/manifest.json', 'utf8'))
    const signed = readFileSync('public/shortcuts/Winner for Life sync.shortcut')
    const source = readFileSync('assets/shortcuts/Winner for Life sync.unsigned.shortcut')
    expect(signed.subarray(0, 4).toString()).toBe('AEA1')
    expect(createHash('sha256').update(signed).digest('hex')).toBe(manifest.signed_sha256)
    expect(createHash('sha256').update(source).digest('hex')).toBe(manifest.source_sha256)
    // The signing receipt must be for this exact source: a rebuilt release that was never re-signed fails here.
    expect(manifest.signed_from_sha256).toBe(manifest.source_sha256)
    expect(APPLE_SHORTCUT_DOWNLOAD).toBe(`${import.meta.env.BASE_URL}shortcuts/Winner%20for%20Life%20sync.shortcut?v=${manifest.version}`)
    expect(APPLE_SHORTCUT_RELEASE).toBe(manifest.version)
    expect(manifest.name).toBe('Winner for Life sync')
    expect(manifest.signing_mode).toBe('anyone')
  })
})
