import { describe, expect, it } from 'vitest'
import { claimPending, fromTagged, plainText, resolvePending, splitMentions, toTagged, withPending, type PendingMessage } from './chat'
import type { ChatMessage } from './types'

const ANN = '00000000-0000-0000-0000-00000000000a'
const ANNA = '00000000-0000-0000-0000-00000000000b'

describe('chat mentions', () => {
  it('tags only picked names, longest first, on word boundaries', () => {
    const picked = new Map([
      ['Ann', ANN],
      ['Anna', ANNA],
    ])
    const { body, mentions } = toTagged(' hi @Anna and @Ann, not @Annabel ', picked)
    expect(body).toBe(`hi @[Anna](u:${ANNA}) and @[Ann](u:${ANN}), not @Annabel`)
    expect(mentions).toEqual([ANNA, ANN])
  })

  it('drops picked people whose name was deleted from the text', () => {
    expect(toTagged('hello', new Map([['Ann', ANN]]))).toEqual({ body: 'hello', mentions: [] })
  })

  it('splits a body into text and mentions', () => {
    expect(splitMentions(`@[Ann](u:${ANN}) ok @[Anna](u:${ANNA})`)).toEqual([
      { name: 'Ann', id: ANN },
      ' ok ',
      { name: 'Anna', id: ANNA },
    ])
    expect(splitMentions('no tags')).toEqual(['no tags'])
  })

  it('round-trips for editing', () => {
    const { body } = toTagged('hey @Ann', new Map([['Ann', ANN]]))
    const { text, picked } = fromTagged(body)
    expect(text).toBe('hey @Ann')
    expect(toTagged(text, picked).body).toBe(body)
    expect(plainText(body)).toBe('hey @Ann')
  })

  it('ignores malformed tags', () => {
    expect(splitMentions('@[x](u:bad id)')).toEqual(['@[x](u:bad id)'])
  })
})

describe('pending messages', () => {
  const ME = 'me'
  const msg = (id: string, body: string, author = ME): ChatMessage => ({
    id, conversation_id: 'c', author_id: author, body, mentions: [], reply_to: null, reactions: {},
    edited_at: null, created_at: '2026-12-19T10:00:00Z', deleted_at: null,
  })
  const temp = (key: string, body: string): PendingMessage => ({ key, message: { ...msg(key, body), sending: true } })

  it('shows a copy once: realtime first, then the send call', () => {
    let pending = [temp('t1', 'hi')]
    const real = msg('r1', 'hi')
    pending = claimPending(pending, real, ME)
    expect(withPending([real], pending)).toEqual([{ ...real, key: 't1' }])
    pending = resolvePending(pending, 't1', 'r1')
    expect(withPending([real], pending).map((m) => [m.id, m.key])).toEqual([['r1', 't1']])
  })

  it('keeps the copy until its message is loaded', () => {
    const pending = resolvePending([temp('t1', 'hi')], 't1', 'r1')
    expect(withPending([], pending).map((m) => m.key)).toEqual(['t1'])
  })

  it('the send call fixes a wrong guess between two equal texts', () => {
    let pending = [temp('t1', 'ok'), temp('t2', 'ok')]
    pending = claimPending(pending, msg('r2', 'ok'), ME) // the second send landed first
    pending = resolvePending(pending, 't2', 'r2')
    pending = resolvePending(pending, 't1', 'r1')
    expect(withPending([msg('r1', 'ok'), msg('r2', 'ok')], pending).map((m) => m.key)).toEqual(['t1', 't2'])
  })

  it('ignores other people and other texts', () => {
    const pending = [temp('t1', 'hi')]
    expect(claimPending(pending, msg('x', 'hi', 'ann'), ME)).toBe(pending)
    expect(claimPending(pending, msg('x', 'bye'), ME)).toBe(pending)
  })
})
