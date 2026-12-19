// Chat message text. A mention is stored in the body as @[name](u:<uuid>) and drawn as a pill.
// While typing, the composer shows plain "@name"; tags are added only when sending.
import type { ChatMessage } from './types'

// Ids are uuids on the server; demo friends have ids like "demo-giulia".
const TAG = /@\[([^\]\n]{1,40})\]\(u:([\w-]{1,64})\)/g

export type TextPart = string | { name: string; id: string }

/** Body split into plain text and mentions, in order. */
export function splitMentions(body: string): TextPart[] {
  const parts: TextPart[] = []
  let at = 0
  for (const m of body.matchAll(TAG)) {
    if (m.index > at) parts.push(body.slice(at, m.index))
    parts.push({ name: m[1], id: m[2] })
    at = m.index + m[0].length
  }
  if (at < body.length) parts.push(body.slice(at))
  return parts
}

/** Body with tags turned back into "@name" (previews, notifications, editing). */
export const plainText = (body: string) => body.replace(TAG, '@$1')

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Turns "@name" for each picked person into a tag. Returns the body and the ids actually mentioned.
 * Longer names go first, and a name must end at a non-letter, so "@Ann" never eats "@Anna".
 */
export function toTagged(text: string, picked: Map<string, string>): { body: string; mentions: string[] } {
  let body = text.trim()
  const mentions: string[] = []
  for (const [name, id] of [...picked].sort((a, b) => b[0].length - a[0].length)) {
    const re = new RegExp(`@${escape(name)}(?![\\p{L}\\p{N}_])`, 'gu')
    if (!re.test(body)) continue
    body = body.replace(re, `@[${name.replace(/[[\]()\n]/g, '')}](u:${id})`)
    mentions.push(id)
  }
  return { body, mentions }
}

/** The reverse of toTagged, to edit a sent message. */
export function fromTagged(body: string): { text: string; picked: Map<string, string> } {
  const picked = new Map<string, string>()
  for (const m of body.matchAll(TAG)) picked.set(m[1], m[2])
  return { text: plainText(body), picked }
}

/** A message of mine shown before the server confirms it. `realId` is set once the server id is known. */
export interface PendingMessage {
  key: string
  message: ChatMessage
  realId?: string
}

/**
 * Ties a confirmed message of mine (e.g. from realtime, which can beat the send call) to the oldest
 * unclaimed copy with the same text, so the two never show at once.
 */
export function claimPending(pending: PendingMessage[], m: ChatMessage, me: string): PendingMessage[] {
  if (m.author_id !== me || pending.some((p) => p.realId === m.id)) return pending
  const i = pending.findIndex((p) => !p.realId && p.message.conversation_id === m.conversation_id && p.message.body === m.body)
  return i < 0 ? pending : pending.map((p, j) => (j === i ? { ...p, realId: m.id } : p))
}

/** The send call returned this copy's id: it wins over a guess made by claimPending. */
export const resolvePending = (pending: PendingMessage[], key: string, id: string): PendingMessage[] =>
  pending.map((p) => (p.key === key ? { ...p, realId: id } : p.realId === id ? { ...p, realId: undefined } : p))

/**
 * Server messages plus the copies still on their way. A confirmed message keeps its copy's key,
 * so the bubble is not redrawn (no flash, no second animation) when the server answers.
 */
export function withPending(messages: ChatMessage[], pending: PendingMessage[]): (ChatMessage & { key: string })[] {
  const keyOf = new Map(pending.flatMap((p) => (p.realId ? [[p.realId, p.key] as const] : [])))
  const have = new Set(messages.map((m) => m.id))
  return [
    ...messages.map((m) => ({ ...m, key: keyOf.get(m.id) ?? m.id })),
    ...pending.filter((p) => !p.realId || !have.has(p.realId)).map((p) => ({ ...p.message, key: p.key })),
  ]
}
