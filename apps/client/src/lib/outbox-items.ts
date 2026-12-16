import type { Item } from '@offsite/core/items'
import type { PendingPrompt } from './store'

type UserItem = Extract<Item, { kind: 'user' }>

const prefix = 'outbox:'

export function outboxKey(id: string) {
  return prefix + id
}

export function promptId(key: string) {
  return key.startsWith(prefix) ? key.slice(prefix.length) : null
}

function pendingItem(prompt: PendingPrompt): UserItem {
  return {
    id: outboxKey(prompt.id),
    parent: null,
    time: null,
    kind: 'user',
    text: prompt.prompt.text,
    images: prompt.prompt.images,
    format: 'text',
  }
}

// Older providers don't echo a client ID. Consume each matching message
// only once, even when the user sends the same text several times.
function matchLegacy(legacy: UserItem[], prompt: PendingPrompt) {
  const index = legacy.findIndex(
    (item) =>
      item.time !== null &&
      item.time >= prompt.createdAt &&
      item.text === prompt.prompt.text &&
      item.images.length === prompt.prompt.images.length
  )
  if (index < 0) {
    return false
  }
  legacy.splice(index, 1)
  return true
}

export function placePrompts(items: Item[], prompts: PendingPrompt[]) {
  const visible = items.filter((item) => item.parent === null)
  const trailing: UserItem[] = []
  let lastPending: PendingPrompt | undefined
  if (prompts.length === 0) {
    return { visible, trailing, lastPending }
  }

  const delivered = new Set<string>()
  const legacy: UserItem[] = []
  let lastUser = -1
  for (const [index, item] of visible.entries()) {
    if (item.kind === 'user') {
      lastUser = index
      if (item.clientId !== undefined) {
        delivered.add(item.clientId)
      } else {
        legacy.push(item)
      }
    }
  }

  for (const prompt of prompts) {
    if (
      prompt.status === 'queued' ||
      (prompt.status !== 'failed' &&
        (delivered.has(prompt.id) || matchLegacy(legacy, prompt)))
    ) {
      continue
    }
    lastPending = prompt
    const item = pendingItem(prompt)
    const anchor = prompt.afterItemId
      ? visible.findIndex((entry) => entry.id === prompt.afterItemId)
      : -1
    if (anchor === -1) {
      trailing.push(item)
    } else {
      // Keep a steer where it was typed, after any earlier sends that
      // were acknowledged since then. Codex owns its position on delivery.
      lastUser = Math.max(anchor, lastUser) + 1
      visible.splice(lastUser, 0, item)
    }
  }
  return { visible, trailing, lastPending }
}
