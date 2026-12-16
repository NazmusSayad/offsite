import type { Item, OutboxPrompt } from '@offsite/core/items'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mergeTranscriptItems } from '@/api/transcript-items'
import { addToOutbox, receiveOutbox, selectedPrompts } from '@/lib/outbox'
import type { State } from '@/lib/store'
import { listKey, mainRows } from './timeline'

vi.mock('@/api/machines', () => ({}))
vi.mock('@/features/composer/drafts', () => ({}))
vi.mock('@/lib/sessions', () => ({}))
vi.mock('@/lib/utils', () => ({ randomId: () => 'p' + ++sequence }))
vi.mock('@/lib/store', () => ({
  getState: () => state,
  update: (patch: Partial<State>) => {
    Object.assign(state, patch)
    snapshots.push(selectedPrompts(state).map((item) => item.id))
  },
}))

const selection = {
  machine: 'm',
  projectId: 'p',
  sessionId: 's',
  worktreeId: null,
  pending: null,
}
const prompt = { text: 'Focus on mobile', images: [] }
const base = { time: 1, parent: null, turnId: 'turn' }
const original: Item = {
  ...base,
  kind: 'user',
  id: 'u',
  text: 'Check',
  images: [],
  format: 'text',
  startedAtMs: 1,
}
const reply: Item = {
  ...base,
  kind: 'assistant',
  id: 'a',
  text: 'Looking',
  message: 'a',
  phase: 'commentary',
  startedAtMs: 2,
}
const later: Item = {
  ...reply,
  id: 'b',
  message: 'b',
  text: 'Found',
  startedAtMs: 5,
}
const delivered: Item = {
  ...original,
  ...prompt,
  id: 'steer',
  clientId: 'p1',
  startedAtMs: 3,
}

let state: State
let sequence: number
const snapshots: string[][] = []

function keys() {
  return mainRows(state.items, true, '', {
    prompts: selectedPrompts(state),
    sending: false,
  }).map(listKey)
}
function send(): OutboxPrompt {
  const id = addToOutbox(selection, prompt, 'steer', 'active')
  return {
    id,
    ...selection,
    prompt,
    provider: 'codex',
    createdAt: 2,
    status: 'sending',
    sessionStatus: 'active',
  }
}

describe('prompt handoff', () => {
  beforeEach(() => {
    sequence = 0
    snapshots.length = 0
    state = {
      items: [original, reply],
      selection,
      loaded: true,
      outbox: [],
      settings: { provider: 'codex' },
      machines: [{ id: 'm', outbox: [] }],
    } as unknown as State
  })

  it('keeps one keyed user row through the server echo, commentary and delayed delivery', () => {
    const sent = send()
    receiveOutbox('m', [sent])
    receiveOutbox('m', [{ ...sent, status: 'accepted' }])
    expect(snapshots).toEqual([['p1'], ['p1'], ['p1']])
    state.items = mergeTranscriptItems(state.items, [later])
    const expected = ['u', 'a', 'outbox:p1', 'b', 'outbox:p1:working']
    const pending = keys()
    expect(pending).toEqual(expected)
    state.items = mergeTranscriptItems(state.items, [delivered])
    expect(keys()).toEqual(pending)
    receiveOutbox('m', [])
    expect(keys()).toEqual(pending)
    expect(state.outbox).toEqual([])
  })

  it('keeps rapid identical sends in order as acknowledgments arrive', () => {
    const first = send()
    const second = send()
    receiveOutbox('m', [first, second])
    state.items = mergeTranscriptItems(state.items, [later])
    const order = ['u', 'a', 'outbox:p1', 'outbox:p2', 'b']
    expect(keys().slice(0, 5)).toEqual(order)
    state.items = mergeTranscriptItems(state.items, [delivered])
    receiveOutbox('m', [second])
    expect(keys().slice(0, 5)).toEqual(order)
    state.items = mergeTranscriptItems(state.items, [
      { ...delivered, id: 'steer2', clientId: 'p2', startedAtMs: 4 },
    ])
    expect(keys().slice(0, 5)).toEqual(order)
  })

  it('updates replayed client IDs in place and keeps distinct turns separate', () => {
    const next = { ...original, id: 'next', turnId: 'other' }
    const replay = { ...delivered, id: 'replayed' }
    const items = mergeTranscriptItems(
      [original, delivered, later, next],
      [replay, replay]
    )
    expect(items.map((item) => item.id)).toEqual(['u', 'replayed', 'b', 'next'])
  })
})
