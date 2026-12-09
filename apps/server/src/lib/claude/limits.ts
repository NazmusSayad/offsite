import os from 'node:os'
import { query, type SDKRateLimitInfo } from '@anthropic-ai/claude-agent-sdk'
import type { ClaudeLimit, ClaudeLimits } from '@offsite/core/providers'
import type { StoredAccount } from '../../services/accounts.ts'
import { cachedUsage, recordLimits } from '../../services/usage.ts'
import { logger } from '../log.ts'
import { claudeOptions, idle } from './claude.ts'
import { isRecord } from './content.ts'

const log = logger.withTag('usage')

export function recordRunUsage(
  accountId: string | null,
  info: SDKRateLimitInfo
) {
  if (accountId === null) {
    throw new Error('Rate limit event for a run without an account')
  }
  log.info(`account ${accountId} end of run: ${JSON.stringify(info)}`)
  const current = cachedUsage(accountId).limits
  if (current !== null && current.provider !== 'claude') {
    throw new Error(`Account ${accountId} has ${current.provider} limits`)
  }
  const windows = (info as { unifiedWindows?: unknown }).unifiedWindows
  if (windows === undefined) {
    return
  }
  if (!isRecord(windows)) {
    throw new Error(`Unexpected rate limit windows ${JSON.stringify(windows)}`)
  }
  recordLimits(
    accountId,
    {
      provider: 'claude',
      session: runLimit(windows.five_hour) ?? current?.session ?? null,
      weekly: runLimit(windows.seven_day) ?? current?.weekly ?? null,
      fable:
        runLimit(windows.seven_day_overage_included) ?? current?.fable ?? null,
    },
    Date.now()
  )
}

function runLimit(window: unknown): ClaudeLimit | null {
  if (window === undefined) {
    return null
  }
  if (
    !isRecord(window) ||
    typeof window.utilization !== 'number' ||
    typeof window.resetsAt !== 'number'
  ) {
    throw new Error(`Unexpected rate limit window ${JSON.stringify(window)}`)
  }
  return {
    used: Math.min(100, Math.round(window.utilization * 100)),
    resetsAt: window.resetsAt,
  }
}

export async function claudeLimits(
  account: StoredAccount
): Promise<{ limits: ClaudeLimits; measuredAt: number }> {
  const closed = Promise.withResolvers<void>()
  const probe = query({
    prompt: idle(closed.promise),
    options: claudeOptions(account.id, os.homedir()),
  })
  try {
    await probe.initializationResult()
    const usage =
      await probe.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({
        skipBehaviors: true,
      })
    const rateLimits = usage.rate_limits
    log.info(`account ${account.id} usage call: ${JSON.stringify(rateLimits)}`)
    if (rateLimits === null) {
      return {
        limits: {
          provider: 'claude',
          session: null,
          weekly: null,
          fable: null,
        },
        measuredAt: Date.now(),
      }
    }
    const fable = rateLimits.model_scoped?.find(
      (row) => row.display_name === 'Fable'
    )
    return {
      limits: {
        provider: 'claude',
        session: callLimit(
          rateLimits.five_hour,
          windowPrecise(rateLimits.five_hour)
        ),
        weekly: callLimit(
          rateLimits.seven_day,
          windowPrecise(rateLimits.seven_day)
        ),
        fable: callLimit(fable, fablePrecise(rateLimits)),
      },
      measuredAt: measuredAt(rateLimits),
    }
  } finally {
    closed.resolve()
    probe.close()
  }
}

function callLimit(
  window:
    | { utilization: number | null; resets_at: string | null }
    | null
    | undefined,
  precise: number | null
): ClaudeLimit | null {
  if (window === undefined || window === null || window.utilization === null) {
    return null
  }
  return {
    used: Math.min(
      100,
      precise === null
        ? window.utilization
        : Math.floor((Math.round(precise * 10) + 4) / 10)
    ),
    resetsAt:
      window.resets_at === null
        ? null
        : Math.floor(Date.parse(window.resets_at) / 1000),
  }
}

function windowPrecise(window: object | null | undefined) {
  return window !== undefined &&
    window !== null &&
    'utilization_precise' in window &&
    typeof window.utilization_precise === 'number'
    ? window.utilization_precise
    : null
}

function fablePrecise(rateLimits: object) {
  if (!('limits' in rateLimits) || !Array.isArray(rateLimits.limits)) {
    return null
  }
  const row: unknown = rateLimits.limits.find(
    (item: unknown) =>
      isRecord(item) &&
      item.kind === 'weekly_scoped' &&
      isRecord(item.scope) &&
      isRecord(item.scope.model) &&
      item.scope.model.display_name === 'Fable'
  )
  return isRecord(row) && typeof row.percent_precise === 'number'
    ? row.percent_precise
    : null
}

function measuredAt(rateLimits: object) {
  if (
    !('seven_day_breakdown' in rateLimits) ||
    !isRecord(rateLimits.seven_day_breakdown) ||
    typeof rateLimits.seven_day_breakdown.as_of !== 'string'
  ) {
    return Date.now()
  }
  const time = Date.parse(rateLimits.seven_day_breakdown.as_of)
  if (Number.isNaN(time)) {
    throw new Error(
      `Unexpected usage time ${rateLimits.seven_day_breakdown.as_of}`
    )
  }
  return time
}
