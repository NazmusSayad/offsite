import { randomUUID } from 'node:crypto'
import { inStartOrder } from '@offsite/core/item-order'
import type {
  ImageAttachment,
  Item,
  ItemImage,
  ItemStatus,
} from '@offsite/core/items'
import { isRecord } from '../claude/content.ts'
import { saveImage } from '../images.ts'
import { CodexAgents } from './agents.ts'
import { contentText, webDetails } from './output.ts'
import type { Status, ThreadItem, Turn, UserInput } from './types.ts'

const statuses: Record<Status | 'interrupted', ItemStatus> = {
  inProgress: 'running',
  completed: 'completed',
  failed: 'failed',
  declined: 'stopped',
  interrupted: 'stopped',
}

export function turnItems(turns: Turn[], parent: string | null) {
  const agents = new CodexAgents()
  const history = turns.flatMap((turn) => {
    const time = turn.startedAt === null ? null : turn.startedAt * 1000
    const items = inStartOrder(turn.items).flatMap((item) => {
      agents.record(item)
      return toItems(turn.id, item, parent, time)
    })
    if (turn.status === 'failed' && turn.error !== null) {
      items.push({
        ...errorItem(turn.error.message, turn.id),
        parent,
        time,
      })
    }
    if (turn.status === 'failed' || turn.status === 'interrupted') {
      return items.map(stopItem)
    }
    return items
  })
  return history.map((item) => {
    if (item.kind === 'subagent' && item.agentId) {
      return { ...item, status: agents.states.get(item.agentId) ?? item.status }
    }
    return item
  })
}

function stopItem(item: Item): Item {
  if (item.kind === 'assistant' && item.streaming) {
    return { ...item, phase: 'partial_answer', streaming: false }
  }
  return 'status' in item && item.status === 'running'
    ? { ...item, status: 'stopped' }
    : item
}

export function* stoppedItems(turnId: string, items: Iterable<Item>) {
  for (const item of items) {
    if (
      item.id.startsWith(turnId + ':') &&
      !(item.kind === 'command' && item.background !== null) &&
      (('status' in item && item.status === 'running') ||
        (item.kind === 'assistant' && item.streaming))
    ) {
      yield stopItem(item)
    }
  }
}

export function itemId(turnId: string, id: string) {
  return `${turnId}:${id}`
}

export function turnOf(itemId: string) {
  const index = itemId.indexOf(':')
  if (index < 0) {
    throw new Error(`${itemId} is not a Codex item`)
  }
  return itemId.slice(0, index)
}

export function errorItem(text: string, turnId?: string): Item {
  return {
    id: turnId ? itemId(turnId, 'error') : randomUUID(),
    turnId,
    parent: null,
    time: Date.now(),
    kind: 'error',
    text,
  }
}

export function toItems(
  turnId: string,
  item: ThreadItem,
  parent: string | null,
  time: number | null,
  started = false
): Item[] {
  const base = {
    id: itemId(turnId, item.id),
    turnId,
    parent,
    startedAtMs: item.startedAtMs ?? undefined,
    time: item.startedAtMs ?? item.completedAtMs ?? time,
  }
  const status = started ? 'running' : 'completed'
  switch (item.type) {
    case 'userMessage':
      return [
        {
          ...base,
          kind: 'user',
          clientId: item.clientId ?? undefined,
          text: item.content.flatMap(userText).join('\n').trim(),
          images: item.content.flatMap(userImages),
          format: 'text',
        },
      ]
    case 'agentMessage': {
      // Async questions also carry a plain-text copy for older clients.
      const questions = (item.questions ?? []).map((question) =>
        [
          question.title,
          ...(question.options ?? []).map((option) => '- ' + option),
        ].join('\n')
      )
      const text = item.text.trim()
      if (
        item.questions?.length &&
        (!text ||
          text === questions.join('\n\n') ||
          text === questions.join('\n'))
      ) {
        return [
          {
            ...base,
            kind: 'question',
            status,
            answers: null,
            questions: item.questions.map(({ title, options }) => ({
              question: title,
              header: '',
              multiSelect: false,
              options: (options ?? []).map((label) => ({
                label,
                description: '',
              })),
            })),
          },
        ]
      }
      if (!started && !text && !questions.length) {
        return []
      }
      return [
        {
          ...base,
          kind: 'assistant',
          text: [
            item.text,
            ...questions.filter((question) => !item.text.includes(question)),
          ]
            .filter(Boolean)
            .join('\n\n'),
          message: base.id,
          phase: item.phase ?? undefined,
          async: item.delivery === 'async',
          streaming: started,
        },
      ]
    }
    case 'reasoning': {
      const text = [...item.summary, ...item.content].join('\n\n').trim()
      return text === '' ? [] : [{ ...base, kind: 'reasoning', text }]
    }
    case 'plan':
      return [{ ...base, kind: 'plan', plan: item.text }]
    case 'commandExecution':
      return [
        {
          ...base,
          kind: 'command',
          command: item.command,
          actions: item.commandActions,
          exitCode: item.exitCode,
          durationMs: item.durationMs,
          description: '',
          output: item.aggregatedOutput ?? '',
          status: statuses[item.status],
          background: null,
        },
      ]
    case 'fileChange':
      return item.changes.map((change, index) => ({
        ...base,
        id: `${base.id}:${index}`,
        kind: 'file_change',
        path: change.path,
        diffs:
          change.kind.type === 'add'
            ? [{ before: '', after: change.diff }]
            : change.kind.type === 'delete'
              ? [{ before: change.diff, after: '' }]
              : hunks(change.diff),
        output: '',
        status: statuses[item.status],
      }))
    case 'mcpToolCall':
      return [
        {
          ...base,
          kind: 'tool',
          name: `${item.server}.${item.tool}`,
          input: record(item.arguments),
          output:
            item.error?.message ??
            (item.result === null
              ? ''
              : contentText(item.result.content) ||
                (item.result.structuredContent == null
                  ? ''
                  : JSON.stringify(item.result.structuredContent, null, 2))),
          status: statuses[item.status],
        },
      ]
    case 'functionCallOutput':
    case 'dynamicToolCall':
      return [
        {
          ...base,
          kind: 'tool',
          name: [
            item.namespace,
            item.type === 'functionCallOutput' ? item.name : item.tool,
          ]
            .filter(Boolean)
            .join('.'),
          input:
            item.type === 'functionCallOutput' ? {} : record(item.arguments),
          output:
            item.type === 'functionCallOutput'
              ? typeof item.output === 'string'
                ? item.output
                : contentText(item.output)
              : contentText(item.contentItems ?? []),
          status:
            item.type === 'functionCallOutput'
              ? status
              : item.success === false
                ? 'failed'
                : statuses[item.status],
        },
      ]
    case 'collabAgentToolCall':
      if (item.tool === 'spawnAgent') {
        return [
          {
            ...base,
            kind: 'subagent',
            agent: item.model ?? 'Agent',
            description: item.prompt ?? '',
            agentId: item.receiverThreadIds[0] ?? null,
            model: item.model,
            effort: item.reasoningEffort,
            status: statuses[item.status],
          },
        ]
      }
      return [
        {
          ...base,
          kind: 'agent_message',
          action: item.tool,
          target:
            item.receiverThreadIds.length === 1
              ? item.receiverThreadIds[0]
              : null,
          summary:
            item.prompt ??
            (item.receiverThreadIds.length > 1
              ? item.receiverThreadIds.length + ' agents'
              : ''),
          status: statuses[item.status],
        },
      ]
    case 'webSearch':
      return [
        {
          ...base,
          kind: 'web_search',
          ...webDetails(item),
          output: '',
          status,
        },
      ]
    case 'imageView':
      return [
        {
          ...base,
          kind: 'tool',
          name: 'view_image',
          input: { path: item.path },
          output: '',
          status,
        },
      ]
    case 'imageGeneration':
      return [
        {
          ...base,
          kind: 'tool',
          name: 'generate_image',
          input: { path: item.savedPath, prompt: item.revisedPrompt },
          output: item.failure?.type ?? '',
          status: item.failure || item.status === 'failed' ? 'failed' : status,
        },
      ]
    case 'sleep':
      return [
        {
          ...base,
          kind: 'tool',
          name: 'sleep',
          input: { durationMs: item.durationMs },
          output: '',
          status,
        },
      ]
    case 'enteredReviewMode':
    case 'exitedReviewMode':
      return [
        {
          ...base,
          kind: 'notice',
          text: [
            item.type === 'enteredReviewMode'
              ? 'Started review'
              : 'Finished review',
            item.review,
          ]
            .filter(Boolean)
            .join(' — '),
        },
      ]
    case 'contextCompaction':
      return [{ ...base, kind: 'compaction', summary: null }]
    case 'subAgentActivity':
      return item.kind === 'started'
        ? [
            {
              ...base,
              kind: 'subagent',
              activityOnly: true,
              agent: item.agentPath?.split('/').at(-1) || item.model || 'Agent',
              agentId: item.agentThreadId,
              description: item.agentPath ?? '',
              model: item.model ?? null,
              effort: item.reasoningEffort ?? null,
              status: 'running',
            },
          ]
        : []
    case 'hookPrompt':
      return []
    default:
      // New app-server item types must not break the rest of the turn.
      return []
  }
}

function userText(input: UserInput) {
  switch (input.type) {
    case 'text':
      return [input.text.replaceAll(/\[Image: source: [^\]]+\]/g, '')]
    case 'skill':
    case 'mention':
      return [`$${input.name}`]
    case 'image':
      return 'url' in input && input.url.startsWith('data:') ? [] : ['[Image]']
    case 'localImage':
      return [input.path]
    case 'audio':
    case 'localAudio':
      return ['[Audio]']
    default:
      return []
  }
}

export async function imageInputs(
  sessionId: string,
  images: ImageAttachment[]
): Promise<UserInput[]> {
  const files = await Promise.all(
    images.map((image) => saveImage(sessionId, image))
  )
  return [
    ...images.map((image) => ({
      type: 'image' as const,
      url: `data:${image.mediaType};base64,${image.data}`,
    })),
    ...files.map((file) => ({
      type: 'text' as const,
      text: `[Image: source: ${file}]`,
      text_elements: [] as [],
    })),
  ]
}

function userImages(input: UserInput): ItemImage[] {
  if (input.type !== 'image' || !('url' in input)) {
    return []
  }
  const match = /^data:([^;,]+);base64,(.*)$/.exec(input.url)
  if (match === null) {
    return []
  }
  return [{ mediaType: match[1], data: match[2] }]
}

export function hunks(diff: string) {
  const result: { before: string; after: string }[] = []
  let before: string[] = []
  let after: string[] = []
  let inside = false
  function flush() {
    if (inside) {
      result.push({ before: before.join('\n'), after: after.join('\n') })
    }
    before = []
    after = []
  }
  for (const line of diff.split('\n')) {
    if (line.startsWith('@@')) {
      flush()
      inside = true
      continue
    }
    if (!inside || line === '' || line.startsWith('\\')) {
      continue
    }
    if (line.startsWith('-')) {
      before.push(line.slice(1))
    } else if (line.startsWith('+')) {
      after.push(line.slice(1))
    } else {
      before.push(line.slice(1))
      after.push(line.slice(1))
    }
  }
  flush()
  return result
}

function record(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : { value }
}
