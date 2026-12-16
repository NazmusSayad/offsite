import type { Item } from '@offsite/core/items'
import { isEqual } from 'es-toolkit'
import { call } from '@/api/connection'
import { getState, showError, update } from '@/lib/store'

export function watchAgent(
  launch: Extract<Item, { kind: 'subagent' }>,
  agentId: string,
  running: boolean
) {
  const selection = getState().selection
  if (selection === null || selection.sessionId === null) {
    return
  }
  const request = {
    sessionId: selection.sessionId,
    projectId: selection.projectId,
    worktreeId: selection.worktreeId,
    agentId,
    parent: launch.id,
  }
  const machine = selection.machine
  const codex = launch.turnId !== undefined
  let active = true
  let timer: ReturnType<typeof setTimeout> | undefined
  let failures = 0

  function current() {
    return active && getState().selection === selection
  }

  async function refresh() {
    if (!current()) {
      return
    }
    try {
      const loaded = await call(machine, 'sessions.agent', request)
      if (!current()) {
        return
      }
      failures = 0
      const items = getState().items
      const existing = items.filter((item) => item.parent === launch.id)
      // A live item may have arrived after the provider took its snapshot.
      const ids = new Set(loaded.map((item) => item.id))
      const next = [...loaded, ...existing.filter((item) => !ids.has(item.id))]
      if (!isEqual(existing, next)) {
        update({
          items: [
            ...items.filter((item) => item.parent !== launch.id),
            ...next,
          ],
        })
      }
    } catch (error) {
      if (!current()) {
        return
      }
      failures++
      if (!codex || failures === 3) {
        showError(error)
      }
    }
    if (codex && current() && (running || (failures > 0 && failures < 3))) {
      timer = setTimeout(
        () => void refresh(),
        2000 * 2 ** Math.min(failures, 3)
      )
    }
  }

  void refresh()
  return () => {
    active = false
    clearTimeout(timer)
  }
}
