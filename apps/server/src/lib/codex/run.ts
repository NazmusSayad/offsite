import type { SessionSettings } from '@offsite/core/config'
import type { Item, PermissionRequest, Prompt } from '@offsite/core/items'
import type { ContextUsage, TaskStatus } from '@offsite/core/sessions'
import { storedAccount } from '../../services/accounts.ts'
import {
  failQueued,
  queuedFor,
  Handover,
  setOutboxStatus,
} from '../../services/outbox.ts'
import { publish } from '../hub.ts'
import {
  broadcastActivity,
  publishItems,
  runs,
  scheduleAutoResolve,
} from '../live.ts'
import { logger } from '../log.ts'
import { CodexAgents } from './agents.ts'
import {
  type AppServer,
  appServer,
  codexBaseDir,
  type Params,
  type ThreadListener,
} from './app-server.ts'
import { turnInput } from './input.ts'
import { errorItem, stoppedItems } from './items.ts'
import { modePreset, threadPreset } from './presets.ts'
import { reply, toRequest } from './requests.ts'
import { assistantDelta, streamItems } from './stream.ts'
import { CodexTerminals } from './terminals.ts'
import type { ThreadItem, ThreadStarted, Turn } from './types.ts'

const log = logger.withTag('codex')

const IDLE_LIMIT = 30 * 60 * 1000

type Pending = {
  request: PermissionRequest
  id: number | string
  method: string
  params: Params
}

export function codexServer(settings: SessionSettings) {
  return appServer(
    storedAccount('codex', settings.accountId).configDir ?? codexBaseDir
  )
}

export class CodexRun implements ThreadListener {
  readonly provider = 'codex'
  readonly sessionId: string
  readonly cwd: string
  readonly server: AppServer
  readonly pending = new Map<string, Pending>()
  readonly items = new Map<string, Item>()
  readonly closed: Promise<void>
  settings: SessionSettings
  context: ContextUsage | null = null
  running = false
  prompted = false
  compacting = false
  failed = false
  activeAt = Date.now()
  private readonly model: string
  private readonly close: () => void
  private turnId: string | null = null
  private readonly agents = new CodexAgents()
  private readonly terminals: CodexTerminals
  private readonly handover = new Handover()
  private idleTimer: NodeJS.Timeout | undefined

  static async start(cwd: string, settings: SessionSettings) {
    const server = codexServer(settings)
    const result = await server.request<ThreadStarted>('thread/start', {
      cwd,
      approvalsReviewer: 'user',
      ...(settings.model === null ? {} : { model: settings.model }),
      ...threadPreset(settings),
    })
    return new CodexRun(server, result.thread.id, cwd, result.model, settings)
  }

  static async resume(
    sessionId: string,
    cwd: string,
    settings: SessionSettings
  ) {
    const server = codexServer(settings)
    const result = await server.request<ThreadStarted>('thread/resume', {
      threadId: sessionId,
      approvalsReviewer: 'user',
      excludeTurns: true,
      ...(settings.model === null ? {} : { model: settings.model }),
      ...threadPreset(settings),
    })
    return new CodexRun(server, sessionId, cwd, result.model, settings)
  }

  private constructor(
    server: AppServer,
    sessionId: string,
    cwd: string,
    model: string,
    settings: SessionSettings
  ) {
    this.server = server
    this.sessionId = sessionId
    this.terminals = new CodexTerminals({
      server,
      sessionId,
      items: this.items,
      update: (item) => {
        this.put(item)
        if (item.status === 'running') {
          this.tasksChanged()
        }
      },
      warn: (error) => log.warn('Could not list Codex terminals', error),
    })
    this.cwd = cwd
    this.model = model
    this.settings = settings
    const closed = Promise.withResolvers<void>()
    this.closed = closed.promise
    this.close = closed.resolve
    server.threads.set(sessionId, this)
    runs.set(sessionId, this)
    this.armIdleTimer()
  }

  async submit(id: string, prompt: Prompt, delivery: 'queue' | 'steer') {
    if (!this.running) {
      await this.handover.hand(id, () => this.startTurn(id, prompt))
      return
    }
    switch (delivery) {
      case 'steer': {
        const turnId = this.turnId
        if (turnId === null) {
          throw new Error('Codex has no turn to steer')
        }
        await this.handover.hand(id, async () =>
          this.server.request('turn/steer', {
            threadId: this.sessionId,
            clientUserMessageId: id,
            input: await turnInput(this, prompt),
            expectedTurnId: turnId,
          })
        )
        return
      }
      case 'queue':
        setOutboxStatus(id, 'queued')
    }
  }

  steer(id: string) {
    const item = queuedFor(this.sessionId).find((queued) => queued.id === id)
    if (item === undefined) {
      return
    }
    setOutboxStatus(id, 'sending')
    this.submit(id, item.prompt, 'steer').catch((error: unknown) => {
      this.fail(error)
      setOutboxStatus(id, 'failed')
    })
  }

  configure(settings: SessionSettings) {
    this.settings = { ...settings, accountId: this.settings.accountId }
    broadcastActivity()
    publish(this.sessionId, {
      type: 'settings',
      sessionId: this.sessionId,
      settings: this.settings,
    })
  }

  async interrupt() {
    if (this.turnId === null) {
      return
    }
    await this.server.request('turn/interrupt', {
      threadId: this.sessionId,
      turnId: this.turnId,
    })
  }

  stopTask(id: string) {
    return this.agents.states.has(id) && id !== this.sessionId
      ? this.agents.interrupt(this.server, id)
      : this.terminals.stop(id)
  }

  respond(
    requestId: string,
    decision: 'allow' | 'always' | 'deny',
    answers: Record<string, string> | null
  ) {
    const pending = this.pending.get(requestId)
    if (pending === undefined) {
      return
    }
    this.server.reply(
      pending.id,
      reply(pending.method, pending.params, decision, answers)
    )
    this.settle(requestId)
  }

  stop() {
    this.terminals.close()
    if (runs.get(this.sessionId) === this) {
      runs.delete(this.sessionId)
    }
    this.server.threads.delete(this.sessionId)
    clearTimeout(this.idleTimer)
    this.server
      .request('thread/unsubscribe', { threadId: this.sessionId })
      .catch((error: unknown) =>
        log.warn(`could not unload Codex thread:`, error)
      )
      .finally(() => this.end())
  }

  exited() {
    log.warn(`session ${this.sessionId} lost its Codex app server`)
    this.put(
      errorItem(
        this.pending.size === 0
          ? 'Codex stopped'
          : 'Codex stopped, its open requests expired'
      )
    )
    if (runs.get(this.sessionId) === this) {
      runs.delete(this.sessionId)
    }
    this.end()
  }

  notify(method: string, params: Params) {
    this.activeAt = Date.now()
    this.notifyAgent(method, params)
    switch (method) {
      case 'turn/started': {
        const turn = params.turn as Turn
        this.turnId = turn.id
        clearTimeout(this.idleTimer)
        if (!this.running) {
          this.prompted = false
        }
        this.running = true
        broadcastActivity()
        return
      }
      case 'turn/completed': {
        const turn = params.turn as Turn
        if (turn.status === 'failed' && turn.error !== null) {
          this.put(errorItem(turn.error.message, turn.id))
        }
        this.failed = turn.status === 'failed' || turn.status === 'inProgress'
        if (turn.status === 'interrupted' || turn.status === 'failed') {
          for (const item of stoppedItems(turn.id, this.items.values())) {
            this.put(item)
          }
        }
        void this.terminals.refresh()
        this.finishTurn()
        return
      }
      case 'item/started':
      case 'item/completed': {
        const thread = params.item as ThreadItem
        if (thread.type === 'contextCompaction') {
          this.compacting = method === 'item/started'
          broadcastActivity()
          if (this.compacting) {
            return
          }
        }
        for (const item of streamItems(method, params, this.items)) {
          this.put(item)
        }
        return
      }
      case 'item/commandExecution/terminalInteraction':
        void this.terminals.refresh()
        return
      case 'item/agentMessage/delta': {
        if (params.turnId !== this.turnId) {
          return
        }
        const item = assistantDelta(params, this.items)
        if (!item) {
          return
        }
        if (!this.items.has(item.id)) {
          this.put(item)
          return
        }
        this.items.set(item.id, item)
        publish(this.sessionId, {
          type: 'delta',
          sessionId: this.sessionId,
          itemId: item.id,
          text: params.delta as string,
        })
        return
      }
      case 'thread/tokenUsage/updated': {
        const usage = params.tokenUsage as {
          last: { totalTokens: number }
          modelContextWindow: number | null
        }
        this.context = {
          tokens: usage.last.totalTokens,
          window: usage.modelContextWindow,
        }
        publish(this.sessionId, {
          type: 'context',
          sessionId: this.sessionId,
          context: this.context,
        })
        return
      }
      case 'error': {
        const error = params.error as { message: string }
        if (params.willRetry !== true) {
          this.put(errorItem(error.message, params.turnId as string))
        }
        return
      }
      case 'serverRequest/resolved':
        this.settle(String(params.requestId))
        return
      default:
        if (method.startsWith('item/') || method === 'turn/plan/updated') {
          for (const item of streamItems(method, params, this.items)) {
            this.put(item)
          }
        }
    }
  }

  notifyAgent(method: string, params: Params) {
    if (this.agents.notify(method, params)) {
      this.tasksChanged()
    }
  }

  private tasksChanged() {
    broadcastActivity()
    this.armIdleTimer()
  }

  get tasks(): Record<string, TaskStatus> {
    return Object.fromEntries([
      ...this.agents.states,
      ...Array.from(this.terminals.active.keys(), (id) => [id, 'running']),
    ])
  }

  get agentTasks() {
    return this.agents.running
  }

  get backgroundAgents() {
    return this.agentTasks
  }

  get backgroundTasks() {
    return this.backgroundAgents + this.terminals.active.size
  }

  request(id: number | string, method: string, params: Params) {
    if (method === 'mcpServer/elicitation/request') {
      this.server.reply(id, { action: 'decline', content: null, _meta: null })
      return
    }
    const created = toRequest(String(id), method, params, this.items)
    if (created === null) {
      this.server.replyError(id, `offsite does not handle ${method}`)
      return
    }
    const request = scheduleAutoResolve(this.sessionId, created)
    this.pending.set(request.id, { request, id, method, params })
    publish(this.sessionId, {
      type: 'request',
      sessionId: this.sessionId,
      request,
    })
    broadcastActivity()
  }

  private async startTurn(id: string, prompt: Prompt) {
    clearTimeout(this.idleTimer)
    this.running = true
    this.prompted = true
    broadcastActivity()
    try {
      if (prompt.text.trim() === '/compact' && prompt.images.length === 0) {
        await this.server.request('thread/compact/start', {
          threadId: this.sessionId,
        })
        return
      }
      const model = this.settings.model ?? this.model
      const preset = modePreset(this.settings.mode)
      const result = await this.server.request<{ turn: Turn }>('turn/start', {
        threadId: this.sessionId,
        clientUserMessageId: id,
        input: await turnInput(this, prompt),
        model,
        approvalsReviewer: 'user',
        summary: 'detailed',
        ...(this.settings.effort === null
          ? {}
          : { effort: this.settings.effort }),
        ...(preset === null
          ? {}
          : {
              approvalPolicy: preset.approvalPolicy,
              sandboxPolicy: preset.sandboxPolicy,
            }),
        collaborationMode: {
          mode: this.settings.plan ? 'plan' : 'default',
          settings: {
            model,
            reasoning_effort: this.settings.effort,
            developer_instructions: null,
          },
        },
      })
      this.turnId = result.turn.id
    } catch (error) {
      this.running = false
      broadcastActivity()
      this.armIdleTimer()
      throw error
    }
  }

  private finishTurn() {
    this.compacting = false
    this.turnId = null
    this.handover.confirmAll()
    const next = queuedFor(this.sessionId).at(0)
    if (next !== undefined) {
      this.handover
        .hand(next.id, () => this.startTurn(next.id, next.prompt))
        .catch((error: unknown) => {
          this.fail(error)
          setOutboxStatus(next.id, 'failed')
        })
      return
    }
    this.running = false
    broadcastActivity()
    this.armIdleTimer()
  }

  private settle(requestId: string) {
    if (!this.pending.delete(requestId)) {
      return
    }
    publish(this.sessionId, {
      type: 'requestDone',
      sessionId: this.sessionId,
      requestId,
    })
    broadcastActivity()
  }

  private put(item: Item) {
    const arrived =
      item.kind === 'user' && item.parent === null && !this.items.has(item.id)
    this.items.set(item.id, item)
    publishItems(this.sessionId, [item])
    if (item.kind === 'command' && this.terminals.track(item)) {
      this.tasksChanged()
    }
    if (arrived) {
      this.handover.confirmMessage(item.clientId)
    }
  }

  private fail(error: unknown) {
    log.warn(`session ${this.sessionId} failed:`, error)
    this.put(errorItem(error instanceof Error ? error.message : String(error)))
  }

  private armIdleTimer() {
    clearTimeout(this.idleTimer)
    if (this.running || this.backgroundTasks > 0) {
      return
    }
    this.idleTimer = setTimeout(() => {
      if (!this.running && this.pending.size === 0) {
        this.stop()
      }
    }, IDLE_LIMIT)
  }

  private end() {
    this.terminals.close()
    clearTimeout(this.idleTimer)
    for (const requestId of [...this.pending.keys()]) {
      this.settle(requestId)
    }
    this.running = false
    this.handover.confirmAll()
    failQueued(this.sessionId)
    broadcastActivity()
    this.close()
  }
}
