type TimedItem = {
  turnId?: string
  parent?: string | null
  startedAtMs?: number | null
}

// A command or user message can arrive after an update it preceded. Only
// compare provider start times in the same turn. Untimed items stay in place.
export function inStartOrder<T extends TimedItem>(items: T[]): T[] {
  let result = items
  let start = 0
  while (start < items.length) {
    const first = items[start]
    if (first.startedAtMs == null) {
      start++
      continue
    }
    let end = start + 1
    let previous = first.startedAtMs
    let ordered = true
    while (end < items.length) {
      const item = items[end]
      if (
        item.startedAtMs == null ||
        item.turnId !== first.turnId ||
        item.parent !== first.parent
      ) {
        break
      }
      if (item.startedAtMs < previous) {
        ordered = false
      }
      previous = item.startedAtMs
      end++
    }
    if (!ordered) {
      if (result === items) {
        result = items.slice()
      }
      const sorted = items
        .slice(start, end)
        .sort((a, b) => (a.startedAtMs ?? 0) - (b.startedAtMs ?? 0))
      sorted.forEach((item, index) => {
        result[start + index] = item
      })
    }
    start = end
  }
  return result
}
