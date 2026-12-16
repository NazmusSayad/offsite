import type { Item } from '@offsite/core/items'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodexAgents } from './agents.ts'
import type { Params } from './app-server.ts'
import { stoppedItems, turnItems } from './items.ts'
import { completedItem, historyItems, streamItems } from './stream.ts'
import { CodexTerminals } from './terminals.ts'
import type { ThreadItem } from './types.ts'

function command(id: string): Extract<Item, { kind: 'command' }> {
  return {
    id: 'turn:' + id,
    turnId: 'turn',
    time: 0,
    parent: null,
    kind: 'command',
    command: 'pnpm dev',
    output: '',
    description: '',
    status: 'running',
    background: null,
  }
}

function harness() {
  const items = new Map<string, Item>()
  const request = vi.fn<(method: string, params: Params) => Promise<unknown>>()
  const warn = vi.fn()
  const terminals = new CodexTerminals({
    sessionId: 'thread',
    server: {
      request: async <T>(method: string, params: Params) =>
        (await request(method, params)) as T,
    },
    items,
    update,
    warn,
  })
  function update(item: Item) {
    items.set(item.id, item)
    if (item.kind === 'command') {
      terminals.track(item)
    }
  }
  return { items, terminals, update, request, warn }
}

const page = { data: [{ itemId: 'shell', processId: '47' }], nextCursor: null }
const empty = { data: [], nextCursor: null }

describe('Codex background terminals', () => {
  afterEach(() => {
    vi.useRealTimers()
  })
  it('only promotes listed commands and keeps their output and task identity after completion', async () => {
    const { items, terminals, update, request } = harness()
    update(command('foreground'))
    update(command('shell'))
    request
      .mockResolvedValueOnce({ ...empty, nextCursor: 'next' })
      .mockResolvedValueOnce(page)
    await terminals.refresh()
    expect(request).toHaveBeenLastCalledWith(
      'thread/backgroundTerminals/list',
      { threadId: 'thread', cursor: 'next' }
    )
    expect(items.get('turn:foreground')).toMatchObject({ background: null })
    expect(items.get('turn:shell')).toMatchObject({
      background: { taskId: 'turn:shell' },
    })
    expect(
      [...stoppedItems('turn', items.values())].map((item) => item.id)
    ).toEqual(['turn:foreground'])
    const [delta] = streamItems(
      'item/commandExecution/outputDelta',
      { turnId: 'turn', itemId: 'shell', delta: 'ready' },
      items
    )
    update(delta)
    expect(historyItems([], { items })[1]).toMatchObject({
      background: { taskId: 'turn:shell' },
      output: 'ready',
    })
    update(
      completedItem(
        { ...command('shell'), status: 'completed', exitCode: 0 },
        delta
      )
    )
    expect(items.get('turn:shell')).toMatchObject({
      background: { taskId: 'turn:shell' },
      output: 'ready',
      status: 'completed',
      exitCode: 0,
    })
    expect(terminals.active.size).toBe(0)
    terminals.close()
  })

  it('rechecks the exact process before stopping a single task', async () => {
    const { items, terminals, update, request } = harness()
    update(command('shell'))
    request
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce({ terminated: true })
    await terminals.refresh()
    await terminals.stop('turn:shell')
    expect(request).toHaveBeenLastCalledWith(
      'thread/backgroundTerminals/terminate',
      { threadId: 'thread', processId: '47' }
    )
    expect(items.get('turn:shell')).toMatchObject({ status: 'stopped' })
    expect(terminals.active.size).toBe(0)
    await expect(terminals.stop('turn:shell')).rejects.toThrow()
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('does not stop a reused process or mistake a failed list request for completion', async () => {
    const { terminals, update, request, warn } = harness()
    update(command('shell'))
    request
      .mockResolvedValueOnce(page)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        data: [{ itemId: 'different', processId: '47' }],
        nextCursor: null,
      })
      .mockResolvedValueOnce(empty)
    await terminals.refresh()
    await terminals.refresh()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(terminals.active.size).toBe(1)
    await expect(terminals.stop('turn:shell')).rejects.toThrow()
    await terminals.refresh()
    expect(terminals.active.size).toBe(0)
    expect(
      request.mock.calls.every(
        ([method]) => method === 'thread/backgroundTerminals/list'
      )
    ).toBe(true)
  })

  it('keeps a confirmed stop when command completion beats the terminate response', async () => {
    const { items, terminals, update, request } = harness()
    update(command('shell'))
    request
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce(page)
      .mockImplementationOnce(async () => {
        update(
          completedItem(
            { ...command('shell'), status: 'failed', exitCode: 143 },
            items.get('turn:shell')
          )
        )
        return { terminated: true }
      })
    await terminals.refresh()
    await terminals.stop('turn:shell')
    expect(items.get('turn:shell')).toMatchObject({
      status: 'stopped',
      exitCode: 143,
    })
  })

  it('accepts delayed success after a process leaves the list naturally', async () => {
    const { items, terminals, update, request } = harness()
    update(command('shell'))
    request.mockResolvedValueOnce(page).mockResolvedValueOnce(empty)
    await terminals.refresh()
    await terminals.refresh()
    const completed = completedItem(
      { ...command('shell'), status: 'completed', output: 'ok' },
      items.get('turn:shell')
    )
    expect(completed).toMatchObject({
      status: 'completed',
      output: 'ok',
      background: { taskId: 'turn:shell' },
    })
  })

  it('skips fast commands, resumes discovery and cancels pending checks on teardown', async () => {
    vi.useFakeTimers()
    const { terminals, update, request } = harness()
    update(command('short'))
    update({ ...command('short'), status: 'completed' })
    await vi.advanceTimersByTimeAsync(2000)
    expect(request).not.toHaveBeenCalled()
    update(command('shell'))
    request.mockResolvedValue(page)
    await vi.advanceTimersByTimeAsync(1000)
    expect(terminals.active.size).toBe(1)
    terminals.close()
    await vi.advanceTimersByTimeAsync(10000)
    expect(request).toHaveBeenCalledTimes(1)
  })
})

const spawn: ThreadItem = {
  id: 'spawn',
  type: 'collabAgentToolCall',
  tool: 'spawnAgent',
  status: 'completed',
  receiverThreadIds: ['child'],
  agentsStates: { child: { status: 'running' } },
  prompt: 'Investigate',
  model: null,
  reasoningEffort: null,
}
describe('Codex background agents', () => {
  it('distinguishes launch success from child completion and resolves final history status', () => {
    const agents = new CodexAgents()
    agents.record(spawn)
    expect(agents.running).toBe(1)
    const finish: ThreadItem = {
      ...spawn,
      id: 'wait',
      tool: 'wait',
      agentsStates: { child: { status: 'errored' } },
    }
    agents.record(finish)
    expect(agents.running).toBe(0)
    expect(agents.states.get('child')).toBe('failed')
    const items = turnItems(
      [
        {
          id: 'turn',
          startedAt: 1,
          status: 'completed',
          error: null,
          items: [spawn, finish],
        },
      ],
      null
    )
    expect(items[0]).toMatchObject({ kind: 'subagent', status: 'failed' })
  })
  it('keeps a stopped child settled across late spawn and completion events until follow-up', () => {
    const agents = new CodexAgents()
    const activity: ThreadItem = {
      id: 'activity',
      type: 'subAgentActivity',
      agentThreadId: 'child',
      kind: 'started',
    }
    agents.record(activity)
    agents.record({ ...activity, kind: 'interrupted' })
    agents.record(spawn)
    expect(agents.running).toBe(0)
    agents.record({ ...activity, kind: 'completed' })
    agents.notify('turn/completed', {
      threadId: 'child',
      turn: { id: 'old', status: 'completed' },
    })
    expect(agents.states.get('child')).toBe('stopped')
    agents.record({ ...spawn, tool: 'followupTask' })
    expect(agents.running).toBe(1)
  })

  it('cancels a pending interrupt when the child starts another turn during lookup', async () => {
    const agents = new CodexAgents()
    agents.record(spawn)
    const methods: string[] = []
    async function request<T>(method: string): Promise<T> {
      methods.push(method)
      agents.notify('turn/started', { threadId: 'child', turn: { id: 'new' } })
      return { data: [{ id: 'old', status: 'inProgress' }] } as T
    }
    await expect(agents.interrupt({ request }, 'child')).rejects.toThrow()
    expect(methods).toEqual(['thread/turns/list'])
    expect(agents.running).toBe(1)
  })

  it('interrupts the selected child turn and ignores a late earlier completion', async () => {
    const agents = new CodexAgents()
    const { terminals, request } = harness()
    const server = {
      request: async <T>(method: string, params: Params) =>
        (await request(method, params)) as T,
    }
    agents.record(spawn)
    agents.notify('turn/started', {
      threadId: 'child',
      turn: { id: 'current' },
    })
    agents.notify('turn/completed', {
      threadId: 'child',
      turn: { id: 'previous', status: 'completed' },
    })
    expect(agents.running).toBe(1)
    await agents.interrupt(server, 'child')
    expect(request).toHaveBeenCalledWith('turn/interrupt', {
      threadId: 'child',
      turnId: 'current',
    })
    agents.notify('turn/completed', {
      threadId: 'child',
      turn: { id: 'current', status: 'interrupted' },
    })
    expect(agents.states.get('child')).toBe('stopped')
    await expect(agents.interrupt(server, 'unrelated')).rejects.toThrow()
    expect(request).toHaveBeenCalledTimes(1)
    terminals.close()
  })
})
