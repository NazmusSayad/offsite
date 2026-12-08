import { query } from '@anthropic-ai/claude-agent-sdk'
import { claudeOptions } from './claude.ts'

export async function moveClaudeSession(options: {
  sessionId: string
  title: string
  cwd: string
  accountId: string | null
}) {
  const title = options.title.replaceAll(/\s+/g, ' ').trim()
  if (title === '') {
    throw new Error('Name this chat before attaching it to a project')
  }
  const conversation = query({
    prompt: `/rename ${title}`,
    options: {
      ...claudeOptions(options.accountId, options.cwd),
      resume: options.sessionId,
      forkSession: true,
    },
  })
  for await (const message of conversation) {
    if (message.type !== 'result') {
      continue
    }
    if (message.subtype !== 'success') {
      throw new Error(message.errors.join('\n'))
    }
    if (message.is_error) {
      throw new Error(message.result)
    }
    if (message.session_id === options.sessionId) {
      throw new Error('Claude Code did not copy the chat to the project')
    }
    return message.session_id
  }
  throw new Error('Claude Code did not copy the chat to the project')
}
