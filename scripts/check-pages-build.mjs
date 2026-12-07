import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Check the generated release, not the source config: a root build can compile
// successfully but leave every script and stylesheet returning 404 on Pages.
const directory = resolve('dist')
const origin = 'https://s1ddharth-s1ngh.github.io'
const base = '/winner/'
const pageUrl = `${origin}${base}`
function asset(reference, from = pageUrl) {
  const url = new URL(reference, from)
  assert.equal(url.origin, origin, `Unexpected external asset: ${reference}`)
  assert.ok(url.pathname.startsWith(base), `Asset escapes ${base}: ${url.pathname}`)
  const path = resolve(directory, decodeURIComponent(url.pathname.slice(base.length)))
  assert.ok(existsSync(path), `Missing release asset: ${url.pathname}`)
  return url.href
}

const html = readFileSync(resolve(directory, 'index.html'), 'utf8')
const references = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1])
assert.ok(references.some((value) => value.endsWith('.js')), 'No application script')
assert.ok(references.some((value) => value.endsWith('.css')), 'No application stylesheet')
references.forEach((reference) => asset(reference))

const manifestUrl = asset(`${base}manifest.webmanifest`)
const manifest = JSON.parse(readFileSync(resolve(directory, 'manifest.webmanifest'), 'utf8'))
assert.equal(new URL(manifest.start_url, manifestUrl).pathname, base, 'Incorrect PWA start URL')
assert.equal(new URL(manifest.scope, manifestUrl).pathname, base, 'Incorrect PWA scope')
manifest.icons.forEach((icon) => asset(icon.src, manifestUrl))
asset(`${base}sw.js`)
const shortcut = asset(`${base}shortcuts/Winner%20for%20Life%20sync.shortcut`)
assert.equal(readFileSync(resolve(directory, decodeURIComponent(new URL(shortcut).pathname.slice(base.length)))).subarray(0, 4).toString(), 'AEA1', 'Shortcut must be signed')
console.log('Pages release verified: scripts, styles, icons, PWA scope, and signed Apple Health shortcut.')
