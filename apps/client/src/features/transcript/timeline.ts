import type { Item } from '@offsite/core/items'
import type { WorkItem } from '@/features/transcript/tool-details'
import { outboxItems } from '@/lib/outbox'
import type { PendingPrompt } from '@/lib/store'
import { activeWork } from './activity-summary'
import { distinctAgents } from './agent-items'

export type UserItem = Extract<Item, { kind: 'user' }>

export type AgentItem = Extract<
  Item,
  { kind: 'subagent' | 'agent_message' | 'command' }
>

export type QuestionItem = Extract<Item, { kind: 'question' }>

export type ReceivedItem = Extract<Item, { kind: 'received_message' }>

export type SessionItem = Extract<Item, { kind: 'session_message' }>

type Turn = { prompt: UserItem | null; first: boolean; items: Item[] }

export type Row =
  | { kind: 'user'; key: string; item: UserItem; first: boolean }
  | { kind: 'working'; key: string }
  | { kind: 'group'; key: string; entries: WorkItem[]; live: boolean }
  | { kind: 'agent'; key: string; item: AgentItem; live: boolean }
  | { kind: 'received'; key: string; item: ReceivedItem }
  | { kind: 'session'; key: string; item: SessionItem }
  | {
      kind: 'assistant'
      key: string
      slot: string
      message: string
      text: string
      time: number | null
      streaming: boolean
      meta: boolean
      phase?: Extract<Item, { kind: 'assistant' }>['phase']
      async?: boolean
    }
  | { kind: 'error'; key: string; text: string; time: number | null }
  | { kind: 'notice'; key: string; text: string }
  | {
      kind: 'compaction'
      key: string
      summary: string | null
      time: number | null
    }
  | { kind: 'plan'; key: string; plan: string }
  | { kind: 'question'; key: string; item: QuestionItem }

function userKey(item: UserItem) {
  return item.clientId ? `outbox:${item.clientId}` : item.id
}

export function listKey(row: Row) {
  if (row.kind === 'user') {
    return userKey(row.item)
  }
  return row.kind === 'assistant' ? row.slot : row.key
}

export function isTool(row: Row) {
  return row.kind === 'group' || row.kind === 'agent'
}

function turnRows(
  turn: Turn,
  live: { partial: string } | null,
  activeTurnId: string | undefined
): Row[] {
  const rows: Row[] = []
  const turnKey = turn.prompt
    ? userKey(turn.prompt)
    : (turn.items.at(0)?.id ?? 'start')
  let assistants = 0

  if (turn.prompt !== null) {
    rows.push({
      kind: 'user',
      key: turn.prompt.id,
      item: turn.prompt,
      first: turn.first,
    })
  }

  for (const item of turn.items) {
    // A steer starts another display segment within the same Codex turn.
    const active =
      live !== null ||
      (activeTurnId !== undefined && item.turnId === activeTurnId)
    const row = rowOf(item, active, `${turnKey}:assistant:${assistants}`)
    if (row?.kind === 'assistant') {
      assistants++
    }
    const previous = rows.at(-1)
    if (row?.kind === 'group' && previous?.kind === 'group') {
      previous.entries.push(...row.entries)
      previous.live ||= row.live
    } else if (row !== null) {
      rows.push(row)
    }
  }

  const last = rows.at(-1)
  if (live !== null && live.partial === '' && last?.kind === 'group') {
    rows[rows.length - 1] = { ...last, live: true }
  }
  if (live !== null && live.partial !== '') {
    rows.push({
      kind: 'assistant',
      key: `${turnKey}:partial`,
      slot: `${turnKey}:assistant:${assistants}`,
      message: '',
      text: live.partial,
      time: null,
      streaming: true,
      meta: false,
    })
  }
  const activeGroup =
    last?.kind === 'group' && activeWork(last.entries) !== undefined
  const responding = last?.kind === 'assistant' && (last.streaming || last.meta)
  if (live !== null && live.partial === '' && !activeGroup && !responding) {
    rows.push({ kind: 'working', key: `${turnKey}:working` })
  }

  if (
    live === null &&
    last?.kind === 'assistant' &&
    !last.async &&
    !last.phase &&
    !last.streaming
  ) {
    rows[rows.length - 1] = { ...last, meta: true }
  }
  return rows
}

function rowOf(item: Item, live: boolean, slot: string): Row | null {
  switch (item.kind) {
    case 'assistant':
      if ((item.turnId || item.streaming) && !item.text.trim()) {
        return null
      }
      return {
        kind: 'assistant',
        key: item.id,
        slot: item.turnId ? item.id : slot,
        message: item.message,
        text: item.text,
        time: item.time,
        phase: item.phase,
        async: item.async,
        streaming: live && !!item.streaming,
        meta: item.phase === 'final_answer' && !item.async && !item.streaming,
      }
    case 'reasoning':
    case 'file_change':
    case 'web_search':
    case 'skill':
    case 'tool':
      return {
        kind: 'group',
        key: `group:${item.id}`,
        entries: [item],
        live:
          live &&
          item.turnId !== undefined &&
          item.kind !== 'reasoning' &&
          item.status === 'running',
      }
    case 'command':
      return item.background === null
        ? {
            kind: 'group',
            key: `group:${item.id}`,
            entries: [item],
            live:
              live && item.turnId !== undefined && item.status === 'running',
          }
        : { kind: 'agent', key: item.id, item, live }
    case 'subagent':
    case 'agent_message':
      return { kind: 'agent', key: item.id, item, live }
    case 'received_message':
      return { kind: 'received', key: item.id, item }
    case 'session_message':
      return { kind: 'session', key: item.id, item }
    case 'plan':
      return { kind: 'plan', key: item.id, plan: item.plan }
    case 'question':
      return { kind: 'question', key: item.id, item }
    case 'notice':
      return { kind: 'notice', key: item.id, text: item.text }
    case 'compaction':
      return {
        kind: 'compaction',
        key: item.id,
        summary: item.summary,
        time: item.time,
      }
    case 'error':
      return { kind: 'error', key: item.id, text: item.text, time: item.time }
    case 'user':
    case 'todo_list':
      return null
  }
}

export function mainRows(items: Item[], running: boolean, partial: string) {
  return conversationRows(
    items.filter((item) => item.parent === null),
    running,
    partial
  )
}

export function conversationRows(
  items: Item[],
  running: boolean,
  partial: string,
  first = true
) {
  const turns: Turn[] = []
  let answered = !first
  let turnId: string | undefined
  for (const item of distinctAgents(items)) {
    const newTurn =
      item.turnId !== undefined &&
      turnId !== undefined &&
      item.turnId !== turnId
    turnId = item.turnId ?? turnId
    if (item.kind === 'user') {
      turns.push({ prompt: item, first: !answered, items: [] })
      answered = true
      continue
    }
    if (item.kind !== 'notice' && item.kind !== 'error') {
      answered = true
    }
    if (turns.length === 0 || newTurn) {
      turns.push({
        prompt: null,
        first: turns.length === 0 && first,
        items: [],
      })
    }
    turns[turns.length - 1].items.push(item)
  }
  const rows = turns.flatMap((turn, index) =>
    turnRows(
      turn,
      running && index === turns.length - 1 ? { partial } : null,
      running ? turnId : undefined
    )
  )
  if (running && turns.length === 0) {
    rows.push({ kind: 'working', key: 'working' })
  }
  return rows
}

function pendingPrompts(items: Item[], prompts: PendingPrompt[]) {
  if (prompts.length === 0) {
    return prompts
  }
  const delivered = new Set<string>()
  const legacy: UserItem[] = []
  for (const item of items) {
    if (item.kind !== 'user' || item.parent !== null) {
      continue
    }
    if (item.clientId !== undefined) {
      delivered.add(item.clientId)
    } else {
      legacy.push(item)
    }
  }
  return prompts.filter((prompt) => {
    if (prompt.status === 'failed') {
      return true
    }
    if (prompt.status === 'queued' || delivered.has(prompt.id)) {
      return false
    }
    // Older providers don't echo the prompt ID. Each delivered message
    // can account for only one send, even when the user repeats the text.
    const match = legacy.findIndex(
      (item) =>
        item.time !== null &&
        item.time >= prompt.createdAt &&
        item.text === prompt.prompt.text &&
        item.images.length === prompt.prompt.images.length
    )
    if (match === -1) {
      return true
    }
    legacy.splice(match, 1)
    return false
  })
}

export function liveRows(
  items: Item[],
  prompts: PendingPrompt[],
  running: boolean,
  sending: boolean,
  partial: string
) {
  const pending = pendingPrompts(items, prompts)
  if (pending.length === 0 && !sending) {
    return mainRows(items, running, partial)
  }
  const outbox = outboxItems(pending)
  // Keep a steer where it was typed while new commentary and tools arrive.
  // As soon as Codex acknowledges it, the provider owns its position.
  const visible = items.slice()
  const trailing: UserItem[] = []
  let lastUser = -1
  if (outbox.length > 0) {
    for (let index = items.length - 1; index >= 0; index--) {
      if (items[index].parent === null && items[index].kind === 'user') {
        lastUser = index
        break
      }
    }
  }
  for (const [index, item] of outbox.entries()) {
    const after = pending[index].afterItemId
    const at = after
      ? visible.findIndex(
          (entry) => entry.id === after && entry.parent === null
        )
      : -1
    if (at === -1) {
      trailing.push(item)
      continue
    }
    // A previous send may have been acknowledged since this one was typed.
    lastUser = Math.max(at, lastUser) + 1
    visible.splice(lastUser, 0, item)
  }
  const waiting = items.length === 0 && trailing.length > 0
  const rows = mainRows(visible, running && !waiting, partial)
  const last = rows.at(-1)
  const sendingPrompt =
    trailing.length > 0 && pending.at(-1)?.status !== 'failed'
  if (last?.kind === 'working' && sendingPrompt) {
    rows.pop()
  }
  return [
    ...rows,
    ...conversationRows(
      trailing,
      sending ||
        (running && waiting) ||
        (last?.kind === 'working' && sendingPrompt),
      waiting ? partial : '',
      waiting
    ),
  ]
}
