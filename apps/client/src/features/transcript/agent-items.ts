import type { Item } from '@offsite/core/items'

// Codex can report a child through both spawnAgent and subAgentActivity.
// Prefer the spawn item, which also includes the original prompt.
export function distinctAgents(items: Item[]) {
  if (!items.some((item) => item.kind === 'subagent' && item.activityOnly)) {
    return items
  }
  const seen = new Set(
    items.flatMap((item) =>
      item.kind === 'subagent' && !item.activityOnly && item.agentId
        ? [JSON.stringify([item.parent, item.agentId])]
        : []
    )
  )
  return items.filter((item) => {
    if (item.kind !== 'subagent' || !item.activityOnly || !item.agentId) {
      return true
    }
    const key = JSON.stringify([item.parent, item.agentId])
    if (seen.has(key)) {
      return false
    }
    seen.add(key)
    return true
  })
}
