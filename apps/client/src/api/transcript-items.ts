import { inStartOrder } from '@offsite/core/item-order'
import type { Item } from '@offsite/core/items'

export function mergeTranscriptItems(items: Item[], changes: Item[]) {
  const next = items.slice()
  const needsPromptMatch = changes.some(
    (item) => item.kind === 'user' && item.clientId
  )
  const prompts = new Map<string, number>()
  const indices = new Map<string, number>()
  function indexItem(item: Item, index: number) {
    indices.set(item.id, index)
    if (
      needsPromptMatch &&
      item.kind === 'user' &&
      item.parent === null &&
      item.clientId
    ) {
      prompts.set(item.clientId, index)
    }
  }
  items.forEach(indexItem)
  for (const item of changes) {
    const prompt =
      item.kind === 'user' && item.parent === null && item.clientId
        ? prompts.get(item.clientId)
        : undefined
    const index = indices.get(item.id) ?? prompt ?? next.length
    next[index] = item
    indexItem(item, index)
  }
  return changes.some((item) => item.startedAtMs !== undefined)
    ? inStartOrder(next)
    : next
}
