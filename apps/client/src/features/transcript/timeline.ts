import type { Item, OutboxPrompt } from '@offsite/core/items'
import type { WorkItem } from '@/features/transcript/tool-details'
import { outboxItems } from '@/lib/outbox'

export type UserItem = Extract<Item, { kind: 'user' }>

export type AgentItem = Extract<
  Item,
  { kind: 'subagent' | 'agent_message' | 'command' }
>

export type QuestionItem = Extract<Item, { kind: 'question' }>

export type ReceivedItem = Extract<Item, { kind: 'received_message' }>

export type SessionItem = Extract<Item, { kind: 'session_message' }>

export type Turn = { prompt: UserItem | null; first: boolean; items: Item[] }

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

export function isTool(row: Row) {
  return row.kind === 'group' || row.kind === 'agent'
}

export function turnRows(turn: Turn, live: { partial: string } | null): Row[] {
  const rows: Row[] = []
  const turnKey = turn.prompt?.id ?? 'start'
  const slotKey = turn.prompt?.id ?? turn.items.at(0)?.id ?? 'start'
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
    const row = rowOf(item, live !== null, `${slotKey}:assistant:${assistants}`)
    if (row?.kind === 'assistant') {
      assistants++
    }
    const previous = rows.at(-1)
    if (row?.kind === 'group' && previous?.kind === 'group') {
      previous.entries.push(...row.entries)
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
      slot: `${slotKey}:assistant:${assistants}`,
      message: '',
      text: live.partial,
      time: null,
      streaming: true,
      meta: false,
    })
  }
  if (live !== null && live.partial === '') {
    rows.push({ kind: 'working', key: `${turnKey}:working` })
  }

  if (live === null && last?.kind === 'assistant') {
    rows[rows.length - 1] = { ...last, meta: true }
  }
  return rows
}

function rowOf(item: Item, live: boolean, slot: string): Row | null {
  switch (item.kind) {
    case 'assistant':
      return {
        kind: 'assistant',
        key: item.id,
        slot,
        message: item.message,
        text: item.text,
        time: item.time,
        streaming: false,
        meta: false,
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
        live: false,
      }
    case 'command':
      return item.background === null
        ? {
            kind: 'group',
            key: `group:${item.id}`,
            entries: [item],
            live: false,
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
  const turns: Turn[] = []
  let answered = false
  for (const item of items) {
    if (item.parent !== null) {
      continue
    }
    if (item.kind === 'user') {
      turns.push({ prompt: item, first: !answered, items: [] })
      answered = true
      continue
    }
    if (item.kind !== 'notice' && item.kind !== 'error') {
      answered = true
    }
    if (turns.length === 0) {
      turns.push({ prompt: null, first: true, items: [] })
    }
    turns[turns.length - 1].items.push(item)
  }
  const rows = turns.flatMap((turn, index) =>
    turnRows(turn, running && index === turns.length - 1 ? { partial } : null)
  )
  if (running && turns.length === 0) {
    rows.push({ kind: 'working', key: 'working' })
  }
  return rows
}

export function liveRows(
  items: Item[],
  prompts: OutboxPrompt[],
  running: boolean,
  sending: boolean,
  partial: string
) {
  const outbox = outboxItems(
    prompts.filter(
      (prompt) =>
        !items.some(
          (item) =>
            item.kind === 'user' &&
            item.time !== null &&
            item.time >= prompt.createdAt &&
            item.text === prompt.prompt.text
        )
    )
  )
  const waiting = items.length === 0 && outbox.length > 0
  return [
    ...mainRows(items, running && !waiting, partial),
    ...mainRows(
      outbox,
      sending || (running && waiting),
      waiting ? partial : ''
    ),
  ]
}
