import type { Item, OutboxPrompt } from '@offsite/core/items'
import { describe, expect, it } from 'vitest'
import { conversationRows, mainRows } from './timeline'

const user: Item = {
  kind: 'user',
  id: 'u',
  turnId: 't',
  parent: null,
  time: 1,
  format: 'text',
  text: 'Ask',
  images: [],
}
const reply: Item = {
  kind: 'assistant',
  id: 'r',
  turnId: 't',
  parent: null,
  time: 2,
  text: 'Reply',
  message: 'r',
  phase: 'final_answer',
}
const tool: Item = {
  kind: 'tool',
  id: 'a',
  turnId: 't',
  parent: null,
  time: 3,
  name: 'test',
  input: {},
  output: '',
  status: 'completed',
}

const prompt: OutboxPrompt = {
  id: 'send',
  sessionId: 's',
  projectId: 'p',
  worktreeId: null,
  provider: 'codex',
  status: 'sending',
  sessionStatus: 'active',
  createdAt: 0,
  prompt: { text: 'Ask', images: [] },
}

describe('transcript boundaries', () => {
  it('groups adjacent work but respects steers, messages and implicit turns', () => {
    const rows = mainRows(
      [
        user,
        tool,
        { ...tool, id: 'b' },
        { ...reply, phase: 'commentary' },
        { ...tool, id: 'c' },
        { ...user, id: 'steer' },
        { ...tool, id: 'd' },
        { ...tool, id: 'e', turnId: 'other' },
      ],
      false,
      ''
    )
    expect(rows.map((row) => row.key)).toEqual([
      'u',
      'group:a',
      'r',
      'group:c',
      'steer',
      'group:d',
      'group:e',
    ])
    expect(rows[1]).toMatchObject({ entries: [{ id: 'a' }, { id: 'b' }] })
    expect(rows[2]).toMatchObject({ meta: false })
  })

  it('keeps a streaming reply in place across a steer and late text updates', () => {
    const steer = { ...user, id: 'steer' }
    const progress = { ...reply, phase: 'commentary' as const, streaming: true }
    const initial = mainRows([user, progress, steer], true, '')
    expect(initial.map((row) => row.key)).toEqual([
      'u',
      'r',
      'steer',
      'steer:working',
    ])
    expect(initial[1]).toMatchObject({
      slot: 'r',
      streaming: true,
      meta: false,
    })
    const updated = mainRows(
      [
        user,
        { ...progress, text: 'Updated' },
        steer,
        { ...reply, id: 'final' },
      ],
      true,
      ''
    )
    expect(updated.map((row) => row.key)).toEqual(['u', 'r', 'steer', 'final'])
    expect(updated[1]).toMatchObject({
      slot: 'r',
      text: 'Updated',
      streaming: true,
    })
    expect(updated[3]).toMatchObject({ meta: true })
    const next = mainRows(
      [user, progress, { ...steer, turnId: 'next' }],
      true,
      ''
    )
    expect(next[1]).toMatchObject({ streaming: false })
  })

  it('matches the specific sent prompt and keeps identical unsent messages', () => {
    const rows = mainRows([{ ...user, clientId: 'send' }], false, '', {
      prompts: [
        prompt,
        { ...prompt, id: 'repeat' },
        { ...prompt, id: 'failed', status: 'failed' },
      ],
      sending: false,
    })
    expect(rows.map((row) => row.key)).toEqual([
      'u',
      'outbox:repeat',
      'outbox:failed',
    ])
    expect(rows[1]).toMatchObject({ first: false })
  })

  it('does not match two identical sends to one legacy user message', () => {
    const rows = mainRows([user], true, '', {
      prompts: [prompt, { ...prompt, id: 'second' }],
      sending: false,
    })
    expect(rows.map((row) => row.key)).toEqual([
      'u',
      'outbox:second',
      'outbox:second:working',
    ])
  })

  it('shows a first pending send with its partial reply and hides queued prompts', () => {
    const rows = mainRows([], true, 'Starting', {
      prompts: [prompt, { ...prompt, id: 'queued', status: 'queued' }],
      sending: false,
    })
    expect(rows).toMatchObject([
      { kind: 'user', first: true, key: 'outbox:send', item: { text: 'Ask' } },
      { kind: 'assistant', slot: 'outbox:send:assistant:0', text: 'Starting' },
    ])
  })

  it('keeps the working indicator on the active turn when a follow-up fails', () => {
    const rows = mainRows([user], true, '', {
      prompts: [{ ...prompt, status: 'failed' }],
      sending: false,
    })
    expect(rows.map((row) => row.key)).toEqual([
      'u',
      'u:working',
      'outbox:send',
    ])
  })

  it('keeps concurrent work live across a steer, and hides empty interrupted replies', () => {
    const items: Item[] = [
      user,
      tool,
      { ...tool, id: 'pending', status: 'running' },
      { ...reply, text: '', streaming: false },
      { ...user, id: 'steer' },
    ]
    const rows = mainRows(items, true, '')
    expect(rows.map((row) => row.kind)).toEqual([
      'user',
      'group',
      'user',
      'working',
    ])
    expect(rows[1]).toMatchObject({ live: true })
    expect(mainRows(items, false, '')[1]).toMatchObject({ live: false })
  })

  it('avoids a second working row when the last group is thinking', () => {
    const rows = mainRows(
      [
        user,
        {
          id: 'think',
          parent: null,
          time: 2,
          kind: 'reasoning',
          text: 'Review',
        },
      ],
      true,
      ''
    )
    expect(rows.map((row) => row.kind)).toEqual(['user', 'group'])
  })

  it('shows one agent launch alongside a background command and keeps shell groups separate', () => {
    const launch: Item = {
      kind: 'subagent',
      turnId: 't',
      id: 'spawn',
      parent: null,
      time: 1,
      agent: 'Agent',
      agentId: 'child',
      description: 'Check',
      model: null,
      effort: null,
      status: 'completed',
    }
    const activity: Item = { ...launch, id: 'activity', activityOnly: true }
    const command: Item = {
      kind: 'command',
      id: 'exec',
      parent: null,
      time: 2,
      command: 'pnpm dev',
      description: '',
      output: 'ready',
      status: 'running',
      background: { taskId: 'exec', events: [], outputPath: null },
    }
    const rows = mainRows(
      [activity, launch, tool, command, { ...tool, id: 'b' }],
      false,
      ''
    )
    expect(rows.map((row) => row.key)).toEqual([
      'spawn',
      'group:a',
      'exec',
      'group:b',
    ])
    expect(mainRows([activity], false, '')).toMatchObject([
      { kind: 'agent', key: 'activity' },
    ])
  })

  it('retains follow-up user messages in agent conversations', () => {
    const rows = conversationRows(
      [
        { ...reply, parent: 'agent' },
        { ...user, parent: 'agent' },
        { ...tool, parent: 'agent' },
      ],
      false,
      '',
      false
    )
    expect(rows.map((row) => row.kind)).toEqual(['assistant', 'user', 'group'])
    expect(rows[1]).toMatchObject({ first: false })
  })

  it('keeps the same keyed stream through completion and only marks final replies', () => {
    expect(
      mainRows([user, { ...reply, streaming: true }], true, '')
    ).toMatchObject([
      { kind: 'user' },
      { slot: 'r', streaming: true, meta: false },
    ])
    expect(mainRows([user, reply, tool], false, '')[1]).toMatchObject({
      slot: 'r',
      streaming: false,
      meta: true,
    })
    expect(mainRows([user, { ...reply, async: true }], true, '')).toMatchObject(
      [{ kind: 'user' }, { meta: false }, { kind: 'working' }]
    )
    expect(
      mainRows([user, { ...reply, phase: 'commentary' }], false, '')[1]
    ).toMatchObject({ meta: false })
    expect(
      mainRows([user, { ...reply, phase: undefined }], false, '')[1]
    ).toMatchObject({ meta: true })
  })
})
