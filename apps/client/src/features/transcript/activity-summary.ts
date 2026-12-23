import { commandLabel } from './command-summary'
import type { WorkItem } from './tool-details'

const list = new Intl.ListFormat('en', { type: 'conjunction' })

type Activity = { label: string; detail: string; noun: string; plural?: string }

type ToolEntry = Exclude<WorkItem, { kind: 'reasoning' }>

function activity(item: ToolEntry, running: boolean): Activity {
  switch (item.kind) {
    case 'command': {
      const { title, detail } = commandLabel(item)
      switch (title) {
        case 'Read':
          return {
            label: running ? 'Reading' : 'Read',
            detail,
            noun: 'file read',
          }
        case 'Search':
          return {
            label: running ? 'Searching for' : 'Searched for',
            detail,
            noun: 'search',
            plural: 'searches',
          }
        case 'List files':
          return {
            label: running ? 'Listing files' : 'Listed files',
            detail,
            noun: 'directory listing',
          }
        default:
          return { label: running ? 'Running' : 'Ran', detail, noun: 'command' }
      }
    }
    case 'file_change':
      return {
        label: running ? 'Editing' : 'Edited',
        detail: item.path.split(/[\\/]/).at(-1) ?? item.path,
        noun: 'edit',
      }
    case 'web_search':
      return item.url
        ? {
            label: running ? 'Opening' : 'Opened',
            detail: item.url,
            noun: 'page',
          }
        : {
            label: running ? 'Searching the web' : 'Searched the web',
            detail: item.query ?? '',
            noun: 'web search',
            plural: 'web searches',
          }
    case 'skill':
      return {
        label: running ? 'Loading skill' : 'Loaded skill',
        detail: item.skill,
        noun: 'skill',
      }
    case 'tool': {
      const path =
        String(
          item.input.file_path ?? item.input.filePath ?? item.input.path ?? ''
        )
          .split(/[\\/]/)
          .at(-1) ?? ''
      switch (item.name.toLowerCase()) {
        case 'read':
          return {
            label: running ? 'Reading' : 'Read',
            detail: path,
            noun: 'file read',
          }
        case 'view_image':
          return {
            label: running ? 'Viewing' : 'Viewed',
            detail: path,
            noun: 'image view',
          }
        case 'generate_image':
          return {
            label: running ? 'Generating image' : 'Generated image',
            detail: path,
            noun: 'image generation',
          }
        case 'sleep':
          return {
            label: running ? 'Waiting' : 'Waited',
            detail:
              typeof item.input.durationMs === 'number'
                ? item.input.durationMs / 1000 + 's'
                : '',
            noun: 'wait',
          }
        default:
          return {
            label: running ? 'Calling' : 'Called',
            detail: item.name,
            noun: item.name + ' call',
          }
      }
    }
  }
}

export function activeWork(entries: WorkItem[]) {
  const last = entries.at(-1)
  if (last?.kind === 'reasoning') {
    return last
  }
  return entries
    .filter((entry) => entry.kind !== 'reasoning' && entry.status === 'running')
    .at(-1)
}

function splitActions(tools: ToolEntry[]) {
  return tools.flatMap((tool): ToolEntry[] => {
    if (
      tool.kind === 'command' &&
      tool.actions &&
      tool.actions.length > 1 &&
      tool.actions.every((action) => action.type !== 'unknown')
    ) {
      return tool.actions.map((action) => ({ ...tool, actions: [action] }))
    }
    return [tool]
  })
}

function countActions(actions: ToolEntry[]) {
  const counts = new Map<string, { count: number; plural: string }>()
  for (const action of actions) {
    const { noun, plural } = activity(action, false)
    const count = counts.get(noun)?.count ?? 0
    counts.set(noun, { count: count + 1, plural: plural ?? noun + 's' })
  }
  return list.format(
    Array.from(
      counts,
      ([noun, { count, plural }]) => count + ' ' + (count === 1 ? noun : plural)
    )
  )
}

export function activitySummary(entries: WorkItem[], live: boolean) {
  const tools = entries.filter((item) => item.kind !== 'reasoning')
  const active = live ? activeWork(entries) : undefined
  if (active?.kind === 'reasoning') {
    return 'Thinking'
  }
  if (active) {
    const running = tools.filter((tool) => tool.status === 'running')
    if (running.length > 1) {
      return 'Running ' + countActions(splitActions(running))
    }
  }
  const actions = splitActions(tools)
  const single = active ?? (actions.length === 1 ? actions[0] : undefined)
  if (single) {
    const { label, detail, noun } = activity(single, active !== undefined)
    if (single.status === 'failed' || single.status === 'stopped') {
      const state = single.status === 'failed' ? 'Failed' : 'Stopped'
      return [state, noun, detail].filter(Boolean).join(' ')
    }
    if (active?.kind === 'tool' && active.output) {
      return [active.name, active.output.split('\n')[0]].join(' · ')
    }
    return [label, detail.split('\n')[0]].filter(Boolean).join(' ')
  }
  if (tools.length === 0) {
    return live ? 'Thinking' : 'Thought'
  }
  const failed = tools.filter((item) => item.status === 'failed').length
  const stopped = tools.filter((item) => item.status === 'stopped').length
  return [
    countActions(actions),
    failed && failed + ' failed',
    stopped && stopped + ' stopped',
  ]
    .filter(Boolean)
    .join(' · ')
}
