import type { ClaudeLimit, ClaudeLimits } from '@offsite/core/providers'

export function claudeRows(limits: ClaudeLimits) {
  return [
    { key: 'session', name: 'Session', limit: limits.session },
    { key: 'weekly', name: 'Weekly', limit: limits.weekly },
    { key: 'fable', name: 'Fable', limit: limits.fable },
  ].flatMap((row) =>
    row.limit === null
      ? []
      : [
          {
            key: row.key,
            name: row.name,
            left: 100 - row.limit.used,
            resetsAt: row.limit.resetsAt,
            reached: row.limit.used >= 100,
          },
        ]
  )
}

export function claudeMeter(limits: ClaudeLimits) {
  return { short: leftOf(limits.session), long: leftOf(limits.weekly) }
}

function leftOf(limit: ClaudeLimit | null) {
  return limit === null ? null : 100 - limit.used
}
