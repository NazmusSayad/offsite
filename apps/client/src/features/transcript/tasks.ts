import type { Item, ItemStatus } from '@offsite/core/items'
import type { SessionActivity } from '@offsite/core/sessions'
import { selectedActivity, type State } from '@/lib/store'
import { distinctAgents } from './agent-items'
import { commandSummary } from './command-summary'

const labels: Record<ItemStatus, string> = {
  running: 'Running',
  completed: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
}

export function threadTasks(
  items: Item[],
  activity: SessionActivity | undefined
) {
  return {
    agents: distinctAgents(items).flatMap((item) =>
      item.kind === 'subagent'
        ? [
            {
              item,
              agentId: item.agentId,
              status: statusOf(item.status, item.agentId, activity),
            },
          ]
        : []
    ),
    tasks: items.flatMap((item) =>
      item.kind === 'command' && item.background !== null
        ? [
            {
              item,
              taskId: item.background.taskId,
              path: item.background.outputPath,
              events: item.background.events,
              status: statusOf(item.status, item.background.taskId, activity),
            },
          ]
        : []
    ),
  }
}

export function selectedTasks(state: State) {
  if (state.selection?.sessionId === null) {
    return { agents: [], tasks: [] }
  }
  return threadTasks(
    [...state.earlier, ...state.items],
    selectedActivity(state)
  )
}

export function taskTitle(item: Extract<Item, { kind: 'command' }>) {
  return item.description || commandSummary(item.command).split('\n')[0]
}

function statusOf(
  status: ItemStatus,
  id: string | null,
  activity: SessionActivity | undefined
) {
  const live = id === null ? undefined : activity?.tasks[id]
  if (live !== undefined) {
    return labels[live]
  }
  if (status !== 'running') {
    return labels[status]
  }
  return id === null && activity?.running === true ? 'Running' : 'Stopped'
}
