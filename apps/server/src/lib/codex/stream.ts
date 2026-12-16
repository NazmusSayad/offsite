import { inStartOrder } from '@offsite/core/item-order'
import type { Item } from '@offsite/core/items'
import type { Params } from './app-server.ts'
import { itemId, toItems, turnItems } from './items.ts'
import type { ThreadItem, Turn } from './types.ts'

export function streamItems(
  method: string,
  params: Params,
  items: Map<string, Item>
): Item[] {
  const turnId = params.turnId as string
  if (method === 'item/started' || method === 'item/completed') {
    const thread = params.item as ThreadItem
    const started = method === 'item/started'
    const previous = items.get(itemId(turnId, thread.id))
    const time = previous?.time ?? Date.now()
    const next = toItems(turnId, thread, null, time, started)
    for (const item of next) {
      item.startedAtMs ??= items.get(item.id)?.startedAtMs
    }
    if (thread.type === 'agentMessage' && previous?.kind === 'assistant') {
      // A delta may precede its start event. Never rewind a stream or
      // reopen an already completed reply on a repeated start.
      if (started && (!previous.streaming || previous.text)) {
        return []
      }
      if (!started && next.length === 0) {
        return [{ ...previous, text: '', streaming: false }]
      }
    }
    return started
      ? next
      : next.map((item) => completedItem(item, items.get(item.id)))
  }
  const key =
    method === 'turn/plan/updated' ? 'plan' : (params.itemId as string)
  const id = itemId(turnId, key)
  const previous = items.get(id)
  const base = { id, turnId, parent: null, time: previous?.time ?? Date.now() }
  const delta = params.delta as string
  switch (method) {
    case 'turn/plan/updated': {
      const plan = params.plan as {
        step: string
        status: 'pending' | 'inProgress' | 'completed'
      }[]
      return [
        {
          ...base,
          kind: 'todo_list',
          steps: plan.map((step) => ({
            text: step.step,
            status: step.status === 'inProgress' ? 'running' : step.status,
          })),
        },
      ]
    }

    case 'item/plan/delta':
      return [
        {
          ...base,
          kind: 'plan',
          plan: (previous?.kind === 'plan' ? previous.plan : '') + delta,
        },
      ]
    case 'item/reasoning/summaryTextDelta':
    case 'item/reasoning/textDelta': {
      const text = previous?.kind === 'reasoning' ? previous.text : ''
      return [{ ...base, kind: 'reasoning', text: text + delta }]
    }
    case 'item/reasoning/summaryPartAdded':
      return previous?.kind === 'reasoning'
        ? [{ ...previous, text: previous.text + '\n\n' }]
        : []
    case 'item/mcpToolCall/progress':
      return previous?.kind === 'tool'
        ? [{ ...previous, output: params.message as string }]
        : []
    case 'item/commandExecution/outputDelta':
      return previous?.kind === 'command'
        ? [{ ...previous, output: previous.output + delta }]
        : []
    case 'item/fileChange/patchUpdated':
      return toItems(
        turnId,
        {
          id: key,
          type: 'fileChange',
          status: 'inProgress',
          changes: params.changes as Extract<
            ThreadItem,
            { type: 'fileChange' }
          >['changes'],
        },
        null,
        items.get(id + ':0')?.time ?? Date.now()
      ).map((file) => completedItem(file, items.get(file.id)))
    case 'item/fileChange/outputDelta': {
      const file = items.get(id + ':0')
      return file?.kind === 'file_change'
        ? [{ ...file, output: file.output + delta }]
        : []
    }
    default:
      return []
  }
}

export function completedItem(item: Item, previous: Item | undefined): Item {
  if (previous === undefined) {
    return item
  }
  if (item.kind === 'command' && previous.kind === 'command') {
    return {
      ...item,
      background: previous.background ?? item.background,
      output: item.output || previous.output,
      status: previous.background?.terminated ? 'stopped' : item.status,
    }
  }
  if (
    item.kind === 'file_change' &&
    previous.kind === 'file_change' &&
    item.output === ''
  ) {
    return { ...item, output: previous.output }
  }
  return item
}

export function historyItems(
  turns: Turn[],
  run?: { items: Map<string, Item> }
) {
  const history = turnItems(turns, null)
  if (!run) {
    return history
  }
  const recorded = Map.groupBy(history, (item) => item.turnId)
  const live = Map.groupBy(run.items.values(), (item) => item.turnId)
  const merged: Item[] = []
  for (const turn of turns) {
    const snapshot = recorded.get(turn.id) ?? []
    const updates = live.get(turn.id)
    if (updates) {
      merged.push(...mergeTurn(snapshot, updates, turn.status === 'inProgress'))
      live.delete(turn.id)
    } else {
      merged.push(...snapshot)
    }
  }
  // A new turn may have started while thread/read was in flight.
  for (const item of run.items.values()) {
    if (live.has(item.turnId)) {
      merged.push(item)
    }
  }
  return inStartOrder(merged)
}

function mergeTurn(history: Item[], updates: Item[], running: boolean) {
  // Commands omitted from thread/read belong before the next shared item
  // in this turn. A prompt can have a different provider ID on replay.
  const recordedIds = new Set(history.map((item) => item.id))
  const prompts = new Map<string, string>()
  for (const item of history) {
    if (item.kind === 'user' && item.clientId) {
      prompts.set(item.clientId, item.id)
    }
  }
  const before = new Map<string, Item[]>()
  const shared = new Map<string, Item>()
  let pending: Item[] = []
  for (const item of updates) {
    const id =
      item.kind === 'user' && item.clientId
        ? (prompts.get(item.clientId) ?? item.id)
        : item.id
    if (!recordedIds.has(id)) {
      pending.push(item)
      continue
    }
    shared.set(id, item)
    if (pending.length > 0) {
      before.set(id, pending)
      pending = []
    }
  }
  const merged: Item[] = []
  for (const item of history) {
    merged.push(...(before.get(item.id) ?? []))
    const live = shared.get(item.id)
    merged.push(live ? mergeItem(item, live, running) : item)
  }
  return merged.concat(pending)
}

function mergeItem(recorded: Item, live: Item, running: boolean) {
  if (
    live.kind === 'user' &&
    recorded.kind === 'user' &&
    live.clientId &&
    !recorded.clientId
  ) {
    return { ...recorded, clientId: live.clientId }
  }
  if (live.kind === 'assistant' && recorded.kind === 'assistant') {
    return running && (live.streaming || live.text.startsWith(recorded.text))
      ? live
      : recorded
  }
  // The read snapshot can lag a running tool's latest delta.
  if (
    (live.kind === 'command' && live.background !== null) ||
    ('status' in recorded && recorded.status === 'running') ||
    ((live.kind === 'tool' || live.kind === 'web_search') &&
      (live.status === 'running' || live.status === 'stopped')) ||
    live.kind === 'reasoning' ||
    live.kind === 'plan'
  ) {
    return live
  }
  return completedItem(recorded, live)
}

export function assistantDelta(params: Params, items: Map<string, Item>) {
  const turnId = params.turnId as string
  const id = itemId(turnId, params.itemId as string)
  const previous = items.get(id)
  const text = params.delta as string
  if (!previous) {
    return {
      id,
      turnId,
      parent: null,
      time: Date.now(),
      kind: 'assistant' as const,
      message: id,
      text,
      streaming: true,
    }
  }
  if (previous.kind !== 'assistant' || !previous.streaming) {
    return null
  }
  return { ...previous, text: previous.text + text }
}
