import type { PermissionRequest, Question } from '@offsite/core/items'
import { text, toolItem } from './items.ts'

export function toRequest(options: {
  id: string
  toolName: string
  input: Record<string, unknown>
  title: string | null
  canAlwaysAllow: boolean
}): PermissionRequest {
  switch (options.toolName) {
    case 'AskUserQuestion':
      return {
        id: options.id,
        kind: 'question',
        questions: options.input.questions as Question[],
      }
    case 'ExitPlanMode':
      return { id: options.id, kind: 'plan', plan: text(options.input.plan) }
    default:
      return {
        id: options.id,
        kind: 'approval',
        title: options.title ?? `Allow ${options.toolName}?`,
        canAlwaysAllow: options.canAlwaysAllow,
        item: toolItem(
          {
            type: 'tool_use',
            id: options.id,
            name: options.toolName,
            input: options.input,
          },
          null,
          null,
          () => null
        ),
      }
  }
}
