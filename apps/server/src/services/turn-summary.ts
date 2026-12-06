import path from 'node:path'
import type { Item, ItemStatus } from '@offsite/core/items'
import { sessionHistory } from './session-history.ts'

const IMAGE = /!\[[^\]]*\]\((<[^>]+>|[^)\s]+)\)/g
const COMMAND_LIMIT = 120

export async function turnSummary(sessionId: string, cwd: string) {
  const event = await sessionHistory(sessionId, cwd)
  if (event.type !== 'history') {
    throw new Error(`expected the history of ${sessionId}, got ${event.type}`)
  }
  const items = event.items.filter((item) => item.parent === null)
  const start = items.findLastIndex(
    (item) =>
      item.kind === 'user' &&
      (item.format === 'text' || item.format === 'command')
  )
  const prompt = start === -1 ? null : items[start]
  const turn = items.slice(start + 1)
  const replies = turn.flatMap((item) =>
    item.kind === 'assistant' ? [item] : []
  )
  const reply = replies.at(-1)
  return {
    request: prompt !== null && prompt.kind === 'user' ? prompt.text : '',
    reply: reply === undefined ? '' : reply.text,
    replyId: reply === undefined ? null : reply.id,
    actions: [...new Set(turn.flatMap(action))],
    images: replies.flatMap((item) => sharedImages(item.text, cwd)),
  }
}

export function plainText(markdown: string) {
  return markdown
    .replace(/```[\s\S]*?```/g, '')
    .replace(IMAGE, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

function action(item: Item) {
  switch (item.kind) {
    case 'command':
      return [
        outcome(
          `ran: ${item.description || item.command.slice(0, COMMAND_LIMIT)}`,
          item.status
        ),
      ]
    case 'file_change':
      return [outcome(`edited: ${item.path}`, item.status)]
    case 'web_search':
      return [
        outcome(
          `searched the web: ${item.query ?? item.url ?? ''}`,
          item.status
        ),
      ]
    case 'skill':
      return [outcome(`used the skill: ${item.skill}`, item.status)]
    case 'tool':
      return [outcome(`used the tool: ${item.name}`, item.status)]
    case 'question':
      return item.questions.map((question) =>
        outcome(`asked the developer: ${question.question}`, item.status)
      )
    case 'subagent':
      return [outcome(`started an agent: ${item.description}`, item.status)]
    case 'agent_message':
      return [outcome(`messaged an agent: ${item.summary}`, item.status)]
    case 'plan':
      return ['wrote a plan']
    case 'error':
      return [`error: ${item.text}`]
    case 'user':
    case 'assistant':
    case 'reasoning':
    case 'todo_list':
    case 'received_message':
    case 'session_message':
    case 'compaction':
    case 'notice':
      return []
  }
}

function outcome(text: string, status: ItemStatus) {
  switch (status) {
    case 'failed':
      return `${text} (failed)`
    case 'stopped':
      return `${text} (stopped)`
    case 'running':
    case 'completed':
      return text
  }
}

function sharedImages(text: string, cwd: string) {
  return [...text.matchAll(IMAGE)].flatMap((match) => {
    const target = match[1].replace(/^<(.*)>$/, '$1')
    if (target.startsWith('./')) {
      return [path.resolve(cwd, target)]
    }
    if (
      (target.startsWith('/') && !target.startsWith('//')) ||
      /^[a-z]:\//i.test(target)
    ) {
      return [target]
    }
    return []
  })
}
