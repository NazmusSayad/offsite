import type { TaskStatus } from '@offsite/core/sessions'
import type { AppServer, Params } from './app-server.ts'
import type { ThreadItem, Turn } from './types.ts'

type State = Extract<
  ThreadItem,
  { type: 'collabAgentToolCall' }
>['agentsStates'][string]['status']

const statuses: Record<State, TaskStatus> = {
  pendingInit: 'running',
  running: 'running',
  interrupted: 'stopped',
  completed: 'completed',
  errored: 'failed',
  shutdown: 'stopped',
  notFound: 'stopped',
}

export class CodexAgents {
  readonly states = new Map<string, TaskStatus>()
  private readonly turns = new Map<string, string>()

  get running() {
    return [...this.states.values()].filter((status) => status === 'running')
      .length
  }

  notify(method: string, params: Params) {
    const id = params.threadId as string
    if (method === 'item/completed') {
      return this.record(params.item as ThreadItem)
    }
    if (!this.states.has(id)) {
      return false
    }
    const turn = params.turn as Turn
    if (method === 'turn/started') {
      this.turns.set(id, turn.id)
      return this.set(id, 'running')
    }
    if (
      method === 'turn/completed' &&
      this.states.get(id) === 'running' &&
      (!this.turns.has(id) || this.turns.get(id) === turn.id)
    ) {
      return this.set(
        id,
        turn.status === 'failed'
          ? 'failed'
          : turn.status === 'completed'
            ? 'completed'
            : 'stopped'
      )
    }
    return false
  }

  record(item: ThreadItem) {
    if (item.type === 'subAgentActivity') {
      const id = item.agentThreadId
      if (item.kind === 'started' || item.kind === 'interacted') {
        return this.set(id, 'running')
      }
      // A generic completion can follow a more specific failure or stop.
      const previous = this.states.get(id)
      if (previous === 'failed' || previous === 'stopped') {
        return false
      }
      return this.set(id, item.kind === 'completed' ? 'completed' : 'stopped')
    }
    if (item.type !== 'collabAgentToolCall') {
      return false
    }
    let changed = false
    for (const id of item.receiverThreadIds) {
      if (item.tool === 'spawnAgent' && !this.states.has(id)) {
        changed =
          this.set(
            id,
            item.status === 'failed'
              ? 'failed'
              : item.status === 'interrupted'
                ? 'stopped'
                : 'running'
          ) || changed
      }
      if (this.states.has(id) && item.status === 'completed') {
        if (item.tool === 'interruptAgent' || item.tool === 'closeAgent') {
          changed = this.set(id, 'stopped') || changed
        }
        if (
          item.tool === 'resumeAgent' ||
          item.tool === 'followupTask' ||
          item.tool === 'sendInput'
        ) {
          changed = this.set(id, 'running') || changed
        }
      }
    }
    for (const [id, state] of Object.entries(item.agentsStates)) {
      // A fast child can finish before spawnAgent reports its initial state.
      if (item.tool === 'spawnAgent' && statuses[state.status] === 'running') {
        continue
      }
      if (this.states.has(id)) {
        changed = this.set(id, statuses[state.status]) || changed
      }
    }
    return changed
  }

  private set(id: string, status: TaskStatus) {
    if (status !== 'running') {
      this.turns.delete(id)
    }
    if (this.states.get(id) === status) {
      return false
    }
    this.states.set(id, status)
    return true
  }

  async interrupt(server: Pick<AppServer, 'request'>, threadId: string) {
    if (this.states.get(threadId) !== 'running') {
      throw new Error('This agent is no longer running')
    }
    let turnId = this.turns.get(threadId)
    if (turnId === undefined) {
      const { data } = await server.request<{ data: Turn[] }>(
        'thread/turns/list',
        { threadId, limit: 1 }
      )
      const turn = data[0]
      const current = this.turns.get(threadId)
      if (
        turn?.status !== 'inProgress' ||
        this.states.get(threadId) !== 'running' ||
        (current !== undefined && current !== turn.id)
      ) {
        throw new Error('This agent has no active turn')
      }
      turnId = turn.id
    }
    await server.request('turn/interrupt', { threadId, turnId })
  }
}
