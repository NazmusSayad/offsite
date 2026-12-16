import type { CommandAction } from '@offsite/core/items'

export type Status = 'inProgress' | 'completed' | 'failed' | 'declined'

export type UserInput =
  | { type: 'text'; text: string; text_elements: [] }
  | { type: 'image'; url: string }
  | { type: 'image'; fileId: string }
  | { type: 'audio' | 'localAudio' }
  | { type: 'localImage'; path: string }
  | { type: 'skill'; name: string; path: string }
  | { type: 'mention'; name: string; path: string }

export type ThreadItem = {
  id: string
  startedAtMs?: number | null
  completedAtMs?: number | null
} & (
  | { type: 'userMessage'; clientId?: string | null; content: UserInput[] }
  | {
      type: 'agentMessage'
      phase?: 'commentary' | 'partial_answer' | 'final_answer' | null
      delivery?: 'async' | null
      text: string
      questions?: { title: string; options: string[] | null }[] | null
    }
  | { type: 'plan'; text: string }
  | { type: 'reasoning'; summary: string[]; content: string[] }
  | {
      type: 'commandExecution'
      command: string
      commandActions?: CommandAction[]
      exitCode?: number | null
      durationMs?: number | null
      status: Status
      aggregatedOutput: string | null
    }
  | {
      type: 'fileChange'
      changes: {
        path: string
        kind: { type: 'add' } | { type: 'delete' } | { type: 'update' }
        diff: string
      }[]
      status: Status
    }
  | {
      type: 'mcpToolCall'
      server: string
      tool: string
      status: Status
      arguments: unknown
      result: { content: unknown[]; structuredContent?: unknown } | null
      error: { message: string } | null
    }
  | {
      type: 'dynamicToolCall'
      namespace?: string | null
      success?: boolean | null
      tool: string
      arguments: unknown
      status: Status
      contentItems: unknown[] | null
    }
  | {
      type: 'collabAgentToolCall'
      tool: string
      status: Status | 'interrupted'
      receiverThreadIds: string[]
      agentsStates: Record<
        string,
        {
          status:
            | 'pendingInit'
            | 'running'
            | 'interrupted'
            | 'completed'
            | 'errored'
            | 'shutdown'
            | 'notFound'
        }
      >
      prompt: string | null
      model: string | null
      reasoningEffort: string | null
    }
  | {
      type: 'webSearch'
      results?: unknown[] | null
      query: string
      action:
        | { type: 'search'; query: string | null; queries?: string[] | null }
        | { type: 'openPage'; url: string | null }
        | { type: 'findInPage'; url: string | null; pattern?: string | null }
        | { type: 'other' }
        | null
    }
  | { type: 'imageView'; path: string }
  | { type: 'contextCompaction' }
  | { type: 'hookPrompt' }
  | {
      type: 'functionCallOutput'
      name: string
      namespace: string | null
      output: string | unknown[]
    }
  | { type: 'sleep'; durationMs: number }
  | {
      type: 'imageGeneration'
      status: string
      savedPath?: string
      revisedPrompt: string | null
      failure?: { type: string } | null
    }
  | { type: 'enteredReviewMode' | 'exitedReviewMode'; review: string }
  | {
      type: 'subAgentActivity'
      agentThreadId: string
      agentPath?: string
      model?: string | null
      reasoningEffort?: string | null
      kind: 'started' | 'interacted' | 'interrupted' | 'completed'
    }
)

export type Turn = {
  id: string
  items: ThreadItem[]
  status: 'completed' | 'interrupted' | 'failed' | 'inProgress'
  error: { message: string } | null
  startedAt: number | null
}

export type Thread = {
  id: string
  preview: string
  name: string | null
  cwd: string
  updatedAt: number
  gitInfo: { branch: string | null } | null
  turns: Turn[]
}

export type ThreadStarted = { thread: Thread; model: string }

type RateLimitWindow = {
  usedPercent: number
  windowDurationMins: number | null
  resetsAt: number | null
}

export type RateLimitSnapshot = {
  primary: RateLimitWindow | null
  secondary: RateLimitWindow | null
}

export type CodexModel = {
  model: string
  displayName: string
  description: string
  hidden: boolean
  supportedReasoningEfforts: { reasoningEffort: string }[]
}

export type Skill = { name: string; description: string; path: string }

export type Question = {
  id: string
  header: string
  question: string
  options: { label: string; description: string }[] | null
}
