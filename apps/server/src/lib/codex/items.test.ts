import type { Item } from '@offsite/core/items'
import { describe, expect, it } from 'vitest'
import { toItems, turnItems } from './items.ts'
import {
  assistantDelta,
  completedItem,
  historyItems,
  streamItems,
} from './stream.ts'
import type { ThreadItem, Turn } from './types.ts'

const command: ThreadItem = {
  id: 'c',
  type: 'commandExecution',
  command: 'cat README.md',
  commandActions: [{ type: 'read', name: 'README.md', path: '/src/README.md' }],
  startedAtMs: 1234,
  status: 'inProgress',
  aggregatedOutput: null,
}

function turn(items: ThreadItem[]): Turn {
  return { id: 't', status: 'inProgress', error: null, startedAt: 1, items }
}

describe('Codex transcript', () => {
  it('keeps parsed actions, timing and output across deltas and completion', () => {
    const [start] = toItems('t', command, null, 0, true)
    const [updated] = streamItems(
      'item/commandExecution/outputDelta',
      { turnId: 't', itemId: 'c', delta: 'hello' },
      new Map([[start.id, start]])
    )
    const [final] = toItems(
      't',
      { ...command, status: 'completed', exitCode: 0, durationMs: 53 },
      null,
      0
    )
    expect(completedItem(final, updated)).toMatchObject({
      id: 't:c',
      actions: command.commandActions,
      time: 1234,
      output: 'hello',
      status: 'completed',
      exitCode: 0,
      durationMs: 53,
    })
    expect(
      completedItem({ ...commandItem(), output: 'full' }, updated)
    ).toMatchObject({ output: 'full' })
  })

  it('merges live output once and preserves the streaming assistant in place on reconnect', () => {
    const messages: ThreadItem[] = [
      { type: 'agentMessage', id: 'a', text: 'First' },
      command,
      { type: 'agentMessage', id: 'b', text: 'Second' },
    ]
    const items = new Map<string, Item>([
      ['t:c', { ...commandItem(), output: 'in progress' }],
    ])
    const streaming = assistantDelta(
      { turnId: 't', itemId: 'b', delta: 'Second part' },
      items
    )
    if (!streaming) {
      throw new Error('missing stream')
    }
    items.set(streaming.id, streaming)
    const history = historyItems([turn(messages)], { items })
    expect(history.map((item) => item.id)).toEqual(['t:a', 't:c', 't:b'])
    expect(history[2]).toMatchObject({ text: 'Second part', streaming: true })
    expect(history[1]).toMatchObject({ output: 'in progress' })
  })

  it('keeps commands missing from the snapshot before the answer they preceded', () => {
    const first: ThreadItem = {
      type: 'agentMessage',
      id: 'a',
      text: 'Starting',
    }
    const final: ThreadItem = { type: 'agentMessage', id: 'b', text: 'Done' }
    const live = turnItems(
      [
        turn([
          first,
          command,
          { ...command, id: 'd' },
          final,
          { ...command, id: 'e' },
        ]),
      ],
      null
    )
    const items = new Map(live.map((item) => [item.id, item]))
    const merged = historyItems([turn([first, final])], {
      items,
    })
    expect(merged.map((item) => item.id)).toEqual([
      't:a',
      't:c',
      't:d',
      't:b',
      't:e',
    ])
    const recorded = historyItems([turn([first, command, final])], {
      items,
    })
    expect(recorded).toEqual(merged)
  })

  it('uses start order for overlapping commands without reordering undated history', () => {
    const update: ThreadItem = {
      type: 'agentMessage',
      id: 'update',
      text: 'Progress',
      phase: 'commentary',
      startedAtMs: 1300,
    }
    const rows = turnItems([turn([update, command])], null)
    expect(rows.map((item) => item.id)).toEqual(['t:c', 't:update'])
    expect(
      turnItems([turn([{ ...update, startedAtMs: null }, command])], null).map(
        (item) => item.id
      )
    ).toEqual(['t:update', 't:c'])
  })

  it('renders an async question once, retaining unrelated text', () => {
    const question: ThreadItem = {
      type: 'agentMessage',
      id: 'q',
      phase: 'final_answer',
      delivery: 'async',
      text: 'Which?\n- One\n- Two',
      questions: [{ title: 'Which?', options: ['One', 'Two'] }],
    }
    expect(toItems('t', question, null, 0)).toMatchObject([
      { id: 't:q', kind: 'question' },
    ])
    expect(
      toItems('t', { ...question, text: 'Please choose.' }, null, 0)
    ).toMatchObject([
      { kind: 'assistant', text: 'Please choose.\n\nWhich?\n- One\n- Two' },
    ])
  })

  it('keeps interleaved streams in their original positions around a steer', () => {
    const items = new Map<string, Item>()
    function append(itemId: string, delta: string) {
      const item = assistantDelta({ turnId: 't', itemId, delta }, items)
      if (item) {
        items.set(item.id, item)
      }
    }
    append('a', 'First')
    const [steer] = toItems(
      't',
      {
        id: 'u',
        clientId: 'send',
        type: 'userMessage',
        content: [{ type: 'text', text: 'Change', text_elements: [] }],
      },
      null,
      0
    )
    items.set(steer.id, steer)
    append('b', 'Second')
    append('a', ' update')
    expect(historyItems([], { items })).toMatchObject([
      { id: 't:a', text: 'First update' },
      { id: 't:u', clientId: 'send' },
      { id: 't:b', text: 'Second' },
    ])
    items.set('t:a', {
      ...steer,
      kind: 'assistant',
      message: 't:a',
      text: 'Complete',
    })
    append('a', ' late')
    expect(items.get('t:a')).toMatchObject({ text: 'Complete' })
  })

  it('ends interrupted tools and keeps subagent errors under their parent', () => {
    const items = turnItems(
      [
        { ...turn([command]), status: 'interrupted' },
        { ...turn([]), id: 'f', status: 'failed', error: { message: 'oops' } },
      ],
      'parent'
    )
    expect(items).toMatchObject([
      { status: 'stopped', parent: 'parent' },
      { kind: 'error', parent: 'parent', time: 1000 },
    ])
  })

  it('uses running states and extracts safe, unique web results', () => {
    const web: ThreadItem = {
      id: 'w',
      type: 'webSearch',
      query: '',
      action: { type: 'search', query: null, queries: ['a', 'b'] },
      results: [
        { url: 'https://example.org', title: 'Example' },
        { url: 'https://example.org', title: 'Example' },
        { url: 'javascript:alert(1)' },
        null,
      ],
    }
    expect(toItems('t', web, null, 0, true)[0]).toMatchObject({
      status: 'running',
    })
    expect(toItems('t', web, null, 0)[0]).toMatchObject({
      status: 'completed',
      query: 'a, b',
      results: [{ url: 'https://example.org', title: 'Example' }],
    })
  })

  it('renders tool outputs without dumping binary or encrypted data', () => {
    const items = turnItems(
      [
        turn([
          {
            type: 'functionCallOutput',
            id: '1',
            namespace: 'tools',
            name: 'demo',
            output: [
              { type: 'input_text', text: 'result' },
              { type: 'input_image', image_url: 'data:...' },
              { type: 'encrypted_content', encrypted_content: 'secret' },
            ],
          },
          {
            type: 'mcpToolCall',
            id: '2',
            server: 'db',
            tool: 'count',
            arguments: {},
            status: 'completed',
            error: null,
            result: { content: [], structuredContent: { count: 2 } },
          },
          { type: 'sleep', id: '3', durationMs: 5000 },
          {
            type: 'agentMessage',
            id: '4',
            text: '',
            questions: [{ title: 'Continue?', options: ['Yes'] }],
          },
        ]),
      ],
      null
    )
    expect(items).toMatchObject([
      { name: 'tools.demo', output: 'result\n[Image]\n[Encrypted content]' },
      { name: 'db.count', output: JSON.stringify({ count: 2 }, null, 2) },
      { name: 'sleep', input: { durationMs: 5000 } },
      {
        kind: 'question',
        questions: [{ question: 'Continue?', options: [{ label: 'Yes' }] }],
      },
    ])
  })

  it('streams plan and reasoning independently', () => {
    const items = new Map<string, Item>()
    for (const [method, itemId, delta] of [
      ['item/plan/delta', 'p', 'step'],
      ['item/reasoning/summaryTextDelta', 'r', 'first'],
      ['item/reasoning/summaryPartAdded', 'r', ''],
      ['item/reasoning/summaryTextDelta', 'r', 'second'],
      ['item/plan/delta', 'p', ' one'],
    ]) {
      const [item] = streamItems(method, { turnId: 't', itemId, delta }, items)
      items.set(item.id, item)
    }
    expect([...items.values()]).toMatchObject([
      { plan: 'step one' },
      { text: 'first\n\nsecond' },
    ])
  })
})

function commandItem() {
  const [item] = toItems('t', command, null, 0)
  if (item.kind !== 'command') {
    throw new Error('expected command')
  }
  return item
}
