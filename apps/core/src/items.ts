import type { Provider } from './providers.ts'
import type { Session } from './sessions.ts'

export type ImageAttachment = { mediaType: string; data: string }

export type Prompt = { text: string; images: ImageAttachment[] }

export type OutboxPrompt = {
  id: string
  sessionId: string | null
  projectId: string
  worktreeId: string | null
  provider: Provider
  prompt: Prompt
  status: 'sending' | 'accepted' | 'queued' | 'failed'
  sessionStatus: Session['status']
  createdAt: number
}

export type ItemStatus = 'running' | 'completed' | 'failed' | 'stopped'

export type ItemImage = { mediaType: string; data: string | null }

export type Question = {
  question: string
  header: string
  multiSelect: boolean
  options: { label: string; description: string }[]
}

export type TodoStep = {
  text: string
  status: 'pending' | 'running' | 'completed'
}

export type BackgroundTask = {
  terminated?: boolean
  taskId: string | null
  outputPath: string | null
  events: string[]
}

export type CommandAction =
  | { type: 'read'; name: string; path: string }
  | { type: 'listFiles'; path: string | null }
  | { type: 'search'; query: string | null; path: string | null }
  | { type: 'unknown' }

export type Item = {
  turnId?: string
  startedAtMs?: number
  id: string
  parent: string | null
  time: number | null
} & (
  | {
      kind: 'user'
      clientId?: string
      text: string
      images: ItemImage[]
      format: 'text' | 'command' | 'output'
    }
  | {
      kind: 'assistant'
      text: string
      message: string
      streaming?: boolean
      phase?: 'commentary' | 'partial_answer' | 'final_answer'
      async?: boolean
    }
  | { kind: 'reasoning'; text: string }
  | {
      kind: 'command'
      command: string
      actions?: CommandAction[]
      exitCode?: number | null
      durationMs?: number | null
      description: string
      output: string
      status: ItemStatus
      background: BackgroundTask | null
    }
  | {
      kind: 'file_change'
      path: string
      diffs: { before: string; after: string }[]
      output: string
      status: ItemStatus
    }
  | {
      kind: 'web_search'
      query: string | null
      url: string | null
      results: { title: string; url: string }[]
      output: string
      status: ItemStatus
    }
  | { kind: 'skill'; skill: string; output: string; status: ItemStatus }
  | {
      kind: 'tool'
      name: string
      input: Record<string, unknown>
      output: string
      status: ItemStatus
    }
  | { kind: 'todo_list'; steps: TodoStep[] }
  | { kind: 'plan'; plan: string }
  | {
      kind: 'question'
      questions: Question[]
      answers: Record<string, string> | null
      status: ItemStatus
    }
  | {
      kind: 'subagent'
      activityOnly?: boolean
      agent: string
      description: string
      agentId: string | null
      model: string | null
      effort: string | null
      status: ItemStatus
    }
  | {
      kind: 'agent_message'
      action?: string
      target: string | null
      summary: string
      status: ItemStatus
    }
  | {
      kind: 'received_message'
      sender: string
      target: string | null
      text: string
    }
  | { kind: 'session_message'; sender: string; text: string }
  | { kind: 'compaction'; summary: string | null }
  | { kind: 'notice'; text: string }
  | { kind: 'error'; text: string }
)

export type PermissionRequest = (
  | {
      id: string
      kind: 'approval'
      title: string
      canAlwaysAllow: boolean
      item: Item
    }
  | { id: string; kind: 'plan'; plan: string }
  | {
      id: string
      kind: 'question'
      questions: Question[]
      answers?: AnswerDraft
    }
) & {
  autoResolve?: { at: number; decision: 'allow' | 'deny' }
}

export type AnswerDraft = {
  picked: Record<string, string[]>
  other: Record<string, string>
}

export type PermissionDecision = 'allow' | 'always' | 'deny'
