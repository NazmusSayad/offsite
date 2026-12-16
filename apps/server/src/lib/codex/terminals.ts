import type { Item } from '@offsite/core/items'
import type { AppServer } from './app-server.ts'

type Terminal = { itemId: string; processId: string }
type Page = { data: Terminal[]; nextCursor: string | null }
type Command = Extract<Item, { kind: 'command' }>

type Owner = {
  server: Pick<AppServer, 'request'>
  sessionId: string
  items: Map<string, Item>
  update: (item: Command) => void
  warn: (error: unknown) => void
}

export class CodexTerminals {
  private readonly owner: Owner
  readonly active = new Map<string, string>()
  private timer?: NodeJS.Timeout
  private checking = false
  private closed = false

  constructor(owner: Owner) {
    this.owner = owner
  }

  track(item: Command) {
    if (item.status === 'running') {
      if (item.turnId) {
        this.schedule(800)
      }
      return false
    }
    if (this.watched().length === 0) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    return this.active.delete(item.id)
  }

  close() {
    this.closed = true
    clearTimeout(this.timer)
  }

  private watched() {
    return [...this.owner.items.values()].flatMap((item) =>
      item.kind === 'command' && item.status === 'running' && item.turnId
        ? [{ item, key: item.id.slice(item.turnId.length + 1) }]
        : []
    )
  }

  private schedule(delay: number) {
    if (
      this.closed ||
      this.timer ||
      this.checking ||
      this.watched().length === 0
    ) {
      return
    }
    this.timer = setTimeout(() => void this.refresh(), delay)
    this.timer.unref()
  }

  private async list() {
    const result = new Map<string, string>()
    let cursor: string | null = null
    do {
      const page: Page = await this.owner.server.request(
        'thread/backgroundTerminals/list',
        { threadId: this.owner.sessionId, cursor }
      )
      for (const terminal of page.data) {
        result.set(terminal.itemId, terminal.processId)
      }
      cursor = page.nextCursor
    } while (cursor !== null)
    return result
  }

  async refresh() {
    clearTimeout(this.timer)
    this.timer = undefined
    if (this.closed || this.checking || this.watched().length === 0) {
      return
    }
    this.checking = true
    try {
      const listed = await this.list()
      if (this.closed) {
        return
      }
      for (const entry of this.watched()) {
        const item = entry.item
        const id = item.id
        const processId = listed.get(entry.key)
        if (processId !== undefined && !this.active.has(id)) {
          this.active.set(id, processId)
          this.owner.update({
            ...item,
            background: { taskId: id, outputPath: null, events: [] },
          })
        } else if (this.active.has(id) && this.active.get(id) !== processId) {
          this.finish(id)
        }
      }
    } catch (error) {
      if (
        error instanceof Error &&
        /method not found|unknown (?:request|method)|unsupported method/i.test(
          error.message
        )
      ) {
        this.close()
      }
      this.owner.warn(error)
    } finally {
      this.checking = false
      this.schedule(4000)
    }
  }

  async stop(id: string) {
    const processId = this.active.get(id)
    const entry = this.watched().find((watched) => watched.item.id === id)
    if (
      !processId ||
      !entry ||
      (await this.list()).get(entry.key) !== processId ||
      this.closed ||
      this.active.get(id) !== processId
    ) {
      throw new Error('This Codex terminal is no longer running')
    }
    const { terminated } = await this.owner.server.request<{
      terminated: boolean
    }>('thread/backgroundTerminals/terminate', {
      threadId: this.owner.sessionId,
      processId,
    })
    if (!terminated) {
      throw new Error('Codex did not terminate this terminal')
    }
    // The command completion notification can arrive before the RPC reply.
    this.finish(id, true)
  }

  private finish(id: string, terminated = false) {
    const item = this.owner.items.get(id)
    if (
      !this.closed &&
      item?.kind === 'command' &&
      item.background &&
      (terminated || item.status === 'running')
    ) {
      this.owner.update({
        ...item,
        status: 'stopped',
        background: { ...item.background, terminated },
      })
    }
  }
}
