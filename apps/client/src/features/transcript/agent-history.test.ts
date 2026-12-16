import type { Item } from '@offsite/core/items'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchAgent } from './agent-history'

const { call, showError, update } = vi.hoisted(() => ({
  call: vi.fn(),
  showError: vi.fn(),
  update: vi.fn(),
}))
vi.mock('@/api/connection', () => ({ call }))
vi.mock('@/lib/store', () => ({ getState: () => state, showError, update }))

const launch: Extract<Item, { kind: 'subagent' }> = {
  id: 'launch',
  turnId: 't',
  parent: null,
  agentId: 'child',
  time: 1,
  kind: 'subagent',
  agent: 'Agent',
  description: 'Check',
  status: 'running',
  model: null,
  effort: null,
}
const answer: Item = {
  kind: 'assistant',
  id: 'a',
  message: 'a',
  text: 'Reply',
  time: 2,
  parent: 'launch',
}
const selection = {
  machine: 'm',
  projectId: 'p',
  sessionId: 's',
  worktreeId: null,
}
const state = { selection, items: [launch] as Item[] }

describe('agent history refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.resetAllMocks()
    state.selection = selection
    state.items = [launch]
    update.mockImplementation(({ items }: { items: Item[] }) => {
      state.items = items
    })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('recovers from a temporary failure and skips unchanged snapshots', async () => {
    call.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([answer])
    const close = watchAgent(launch, 'child', true)
    await vi.advanceTimersByTimeAsync(6000)
    expect(call).toHaveBeenCalledTimes(3)
    expect(showError).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledTimes(1)
    expect(state.items).toEqual([launch, answer])
    close?.()
    await vi.advanceTimersByTimeAsync(6000)
    expect(call).toHaveBeenCalledTimes(3)
  })

  it('reloads a finished agent and ignores a superseded request', async () => {
    const old = new Promise<Item[]>((resolve) => {
      setTimeout(() => resolve([{ ...answer, text: 'Stale' }]), 100)
    })
    call.mockReturnValueOnce(old).mockResolvedValue([answer])
    const close = watchAgent(launch, 'child', true)
    close?.()
    state.items = [{ ...launch }]
    watchAgent({ ...launch }, 'child', false)
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(10000)
    expect(call).toHaveBeenCalledTimes(2)
    expect(state.items).toEqual([launch, answer])
  })

  it('preserves a live follow-up and stops polling after navigating away', async () => {
    const followUp: Item = {
      kind: 'user',
      id: 'u',
      time: 3,
      parent: launch.id,
      format: 'text',
      text: 'What about mobile?',
      images: [],
    }
    call.mockResolvedValue([answer])
    watchAgent(launch, 'child', true)
    state.items.push(followUp)
    await vi.advanceTimersByTimeAsync(0)
    expect(state.items).toEqual([launch, answer, followUp])
    state.selection = { ...selection, sessionId: 'other' }
    await vi.advanceTimersByTimeAsync(8000)
    expect(update).toHaveBeenCalledTimes(1)
    expect(call).toHaveBeenCalledTimes(1)
  })
})
