import type { Item } from '@offsite/core/items'
import { describe, expect, it } from 'vitest'
import { stoppedItems, toItems, turnItems } from './items.ts'
import { assistantDelta, historyItems, streamItems } from './stream.ts'
import type { ThreadItem, Turn } from './types.ts'

const user: ThreadItem = {
  type: 'userMessage',
  id: 'user',
  clientId: 'send',
  content: [{ type: 'text', text: 'Check', text_elements: [] }],
}
const reply: ThreadItem = {
  type: 'agentMessage',
  id: 'reply',
  text: 'Complete',
  phase: 'final_answer',
  startedAtMs: 4000,
}
const command: ThreadItem = {
  type: 'commandExecution',
  command: 'pnpm test',
  status: 'inProgress',
  id: 'test',
  startedAtMs: 2000,
  aggregatedOutput: null,
}

function turn(id: string, items: ThreadItem[]): Turn {
  return { id, items, status: 'completed', startedAt: 1, error: null }
}

function run(live: Item[]) {
  return { items: new Map(live.map((item) => [item.id, item])) }
}

describe('reconnecting to Codex', () => {
  it('orders overlapping work within dated sections without moving undated messages', () => {
    const steer = { ...user, clientId: 'steer', id: 'steer' }
    const history = turnItems(
      [turn('t', [user, reply, command, steer, { ...command, id: 'second' }])],
      null
    )
    expect(history.map((item) => item.id)).toEqual([
      't:user',
      't:test',
      't:reply',
      't:steer',
      't:second',
    ])
  })

  it('keeps a live-only background task with its own turn even without a later shared item', () => {
    const first = turn('t', [user])
    const next = turn('next', [{ ...user, clientId: 'next' }, reply])
    const live = turnItems([turn('t', [user, command])], null)
    const history = historyItems([first, next], run(live))
    expect(history.map((item) => item.id)).toEqual([
      't:user',
      't:test',
      'next:user',
      'next:reply',
    ])
  })

  it('matches a replayed prompt by client ID without swallowing a repeated user message', () => {
    const live = turnItems([turn('t', [{ ...user, id: 'live' }])], null)
    const recorded = turn('t', [
      user,
      { ...user, clientId: 'again', id: 'again' },
    ])
    expect(historyItems([recorded], run(live)).map((item) => item.id)).toEqual([
      't:user',
      't:again',
    ])
  })

  it('prefers a completed answer over a stale stream and a live answer over a lagging prefix', () => {
    const partial = { ...reply, text: 'Comp' }
    const live = toItems('t', partial, null, 1, true)
    const final = turn('t', [reply])
    expect(historyItems([final], run(live))).toMatchObject([
      { text: 'Complete', streaming: false },
    ])
    expect(
      historyItems(
        [{ ...turn('t', [partial]), status: 'inProgress' }],
        run(turnItems([final], null))
      )
    ).toMatchObject([{ text: 'Complete', streaming: false }])
  })

  it('ignores a repeated start and closes an empty completion', () => {
    const live = run(toItems('t', reply, null, 1, true))
    const params = { turnId: 't', item: { ...reply, text: '' } }
    expect(streamItems('item/started', params, live.items)).toEqual([])
    const finished = streamItems('item/completed', params, live.items)
    expect(finished).toMatchObject([{ text: '', streaming: false }])
    expect(streamItems('item/started', params, run(finished).items)).toEqual([])
  })

  it('closes interrupted streams, preserves partial text and rejects late deltas', () => {
    const live = toItems('t', reply, null, 1, true)
    const stopped = [...stoppedItems('t', live)]
    expect(stopped).toMatchObject([
      { text: 'Complete', phase: 'partial_answer', streaming: false },
    ])
    expect(
      assistantDelta(
        { turnId: 't', itemId: 'reply', delta: 'late' },
        run(stopped).items
      )
    ).toBeNull()
  })
})
