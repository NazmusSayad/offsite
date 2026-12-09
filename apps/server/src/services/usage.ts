import type { Limits, Usage } from '@offsite/core/providers'
import { claudeLimits } from '../lib/claude/index.ts'
import { codexLimits } from '../lib/codex/index.ts'
import { broadcast } from '../lib/hub.ts'
import { logger } from '../lib/log.ts'
import { type StoredAccount, storedAccounts } from './accounts.ts'

const freshFor = 60_000
const forcedFreshFor = 10_000
const log = logger.withTag('usage')
const entries = new Map<string, Usage>()
const fetching = new Map<string, Promise<Usage>>()

export function cachedUsage(accountId: string): Usage {
  return (
    entries.get(accountId) ?? {
      limits: null,
      lastUsageCallAt: null,
      updatedAt: null,
      updatedBy: null,
      error: null,
    }
  )
}

export function recordLimits(
  accountId: string,
  limits: Limits,
  measuredAt: number
) {
  const current = cachedUsage(accountId)
  if (current.updatedAt !== null && measuredAt <= current.updatedAt) {
    log.info(
      `account ${accountId} ignored limits from a running session measured ${new Date(measuredAt).toISOString()}, stored ones are from ${new Date(current.updatedAt).toISOString()}`
    )
    return
  }
  const usage: Usage = {
    ...current,
    limits,
    updatedAt: measuredAt,
    updatedBy: 'run',
  }
  entries.set(accountId, usage)
  log.debug(`account ${accountId} reported limits from a running session`)
  broadcast({ type: 'usage', accountId, usage })
}

export async function readUsage(accountId: string, force: boolean) {
  const current = cachedUsage(accountId)
  if (
    current.lastUsageCallAt !== null &&
    Date.now() - current.lastUsageCallAt < (force ? forcedFreshFor : freshFor)
  ) {
    log.debug(
      `account ${accountId} served from cache, ${Math.round((Date.now() - current.lastUsageCallAt) / 1000)}s old${force ? ' (forced)' : ''}`
    )
    return current
  }
  const pending = fetching.get(accountId)
  if (pending !== undefined) {
    log.debug(`account ${accountId} joined the fetch in progress`)
    return pending
  }
  const next = fetchUsage(accountId)
  fetching.set(accountId, next)
  try {
    return await next
  } finally {
    fetching.delete(accountId)
  }
}

export function forgetUsage(accountId: string) {
  entries.delete(accountId)
}

async function fetchUsage(accountId: string) {
  const account = storedAccounts().find((item) => item.id === accountId)
  if (account === undefined) {
    throw new Error('That account was removed')
  }
  let usage: Usage
  const started = performance.now()
  log.debug(`fetching limits for ${account.name} (${account.provider})`)
  try {
    const result = await providerLimits(account)
    log.debug(
      `fetched limits for ${account.name} in ${Math.round(performance.now() - started)}ms`
    )
    const current = cachedUsage(accountId)
    if (current.updatedAt !== null && result.measuredAt <= current.updatedAt) {
      log.info(
        `account ${accountId} ignored limits from a usage call measured ${new Date(result.measuredAt).toISOString()}, stored ones are from ${new Date(current.updatedAt).toISOString()}`
      )
      usage = { ...current, lastUsageCallAt: Date.now(), error: null }
    } else {
      usage = {
        limits: result.limits,
        lastUsageCallAt: Date.now(),
        updatedAt: result.measuredAt,
        updatedBy: 'call',
        error: null,
      }
    }
  } catch (error) {
    log.warn(`could not read usage limits for ${account.name}:`, error)
    usage = {
      ...cachedUsage(accountId),
      lastUsageCallAt: Date.now(),
      error: error instanceof Error ? error.message : String(error),
    }
  }
  entries.set(accountId, usage)
  broadcast({ type: 'usage', accountId, usage })
  return usage
}

async function providerLimits(account: StoredAccount) {
  switch (account.provider) {
    case 'claude':
      return claudeLimits(account)
    case 'codex':
      return { limits: await codexLimits(account), measuredAt: Date.now() }
  }
}
