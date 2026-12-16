import type { Item } from '@offsite/core/items'
import type { WorkItem } from '@/features/transcript/tool-details'
import { outboxKey, placePrompts } from '@/lib/outbox-items'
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
  return item.clientId ? outboxKey(item.clientId) : item.id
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

function userRow(item: UserItem, first: boolean): Row {
  return { kind: 'user', key: item.id, item, first }
}

function finishSegment(
  rows: Row[],
  last: Row | undefined,
  key: string,
  assistants: number,
  partial: string | null
) {
  if (partial === null) {
    if (
      last?.kind === 'assistant' &&
      !last.async &&
      !last.phase &&
      !last.streaming
    ) {
      last.meta = true
    }
    return
  }
  if (partial !== '') {
    rows.push({
      kind: 'assistant',
      key: `${key}:partial`,
      slot: `${key}:assistant:${assistants}`,
      message: '',
      text: partial,
      time: null,
      streaming: true,
      meta: false,
    })
    return
  }
  if (last?.kind === 'group') {
    last.live = true
    if (activeWork(last.entries) !== undefined) {
      return
    }
  }
  if (last?.kind === 'assistant' && (last.streaming || last.meta)) {
    return
  }
  rows.push({ kind: 'working', key: `${key}:working` })
}

function rowOf(
  item: Exclude<Item, UserItem>,
  live: boolean,
  slot: string
): Row | null {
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
    case 'command':
      if (item.kind === 'command' && item.background !== null) {
        return { kind: 'agent', key: item.id, item, live }
      }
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
    case 'todo_list':
      return null
  }
}

export function conversationRows(
  items: Item[],
  running: boolean,
  partial: string,
  first = true
) {
  const visible = distinctAgents(items)
  const starts: number[] = []
  let turnId: string | undefined
  for (const [index, item] of visible.entries()) {
    const newTurn =
      item.turnId !== undefined &&
      turnId !== undefined &&
      item.turnId !== turnId
    if (index === 0 || item.kind === 'user' || newTurn) {
      starts.push(index)
    }
    turnId = item.turnId ?? turnId
  }

  const rows: Row[] = []
  let firstPrompt = first
  for (const [index, start] of starts.entries()) {
    const end = starts[index + 1] ?? visible.length
    const head = visible[start]
    const key = head.kind === 'user' ? userKey(head) : head.id
    const live = running && end === visible.length
    let assistants = 0
    let last: Row | undefined
    for (let i = start; i < end; i++) {
      const item = visible[i]
      // A steer starts a new segment, but earlier work in the same
      // Codex turn can still be running.
      const active =
        live || (running && turnId !== undefined && item.turnId === turnId)
      const row =
        item.kind === 'user'
          ? userRow(item, firstPrompt)
          : rowOf(item, active, `${key}:assistant:${assistants}`)
      if (item.kind !== 'notice' && item.kind !== 'error') {
        firstPrompt = false
      }
      if (row === null) {
        continue
      }
      if (row.kind === 'group' && last?.kind === 'group') {
        last.entries.push(...row.entries)
        last.live ||= row.live
        continue
      }
      if (row.kind === 'assistant') {
        assistants++
      }
      rows.push(row)
      last = row
    }
    finishSegment(rows, last, key, assistants, live ? partial : null)
  }
  if (running && visible.length === 0) {
    rows.push({ kind: 'working', key: 'working' })
  }
  return rows
}

export function mainRows(
  items: Item[],
  running: boolean,
  partial: string,
  outbox?: { prompts: PendingPrompt[]; sending: boolean }
) {
  const { prompts = [], sending = false } = outbox ?? {}
  const { visible, trailing, lastPending } = placePrompts(items, prompts)
  if (items.length === 0 && trailing.length > 0) {
    return conversationRows(trailing, running || sending, partial)
  }

  const rows = conversationRows(visible, running, partial)
  const tail = trailing.at(-1)
  // A failed send stays below the current turn's working indicator.
  const moveWorking =
    tail !== undefined &&
    lastPending?.status !== 'failed' &&
    rows.at(-1)?.kind === 'working'
  if (moveWorking) {
    rows.pop()
  }
  for (const item of trailing) {
    rows.push(userRow(item, false))
  }
  if (sending || moveWorking) {
    rows.push({ kind: 'working', key: tail ? `${tail.id}:working` : 'working' })
  }
  return rows
}
