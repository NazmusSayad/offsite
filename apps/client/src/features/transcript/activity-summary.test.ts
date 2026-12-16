import type { Item } from '@offsite/core/items'
import { describe, expect, it } from 'vitest'
import { activitySummary } from './activity-summary'
import { commandSummary } from './command-summary'

const command: Extract<Item, { kind: 'command' }> = {
  id: '1',
  parent: null,
  time: null,
  kind: 'command',
  command: "/bin/zsh -lc 'pnpm test'",
  description: '',
  output: '',
  background: null,
  status: 'completed',
}

describe('activity summaries', () => {
  it('unwraps common shells while preserving compound commands', () => {
    expect(activitySummary([command], false)).toBe('Ran pnpm test')
    expect(commandSummary(`/usr/bin/bash -lc 'echo '\\''ok'\\'''`)).toBe(
      "echo 'ok'"
    )
    expect(commandSummary("sh -c 'ok' && echo after")).toBe(
      "sh -c 'ok' && echo after"
    )
  })

  it('distinguishes file reads and searches from other commands', () => {
    const read = {
      ...command,
      actions: [
        { type: 'read' as const, name: 'index.ts', path: '/a/index.ts' },
      ],
    }
    const search = {
      ...command,
      actions: [{ type: 'search' as const, query: 'needle', path: null }],
    }
    expect(
      activitySummary(
        [{ ...command, actions: [...read.actions, ...search.actions] }],
        false
      )
    ).toBe('1 file read and 1 search')
    expect(activitySummary([read], false)).toBe('Read index.ts')
    expect(activitySummary([read, search, search, command], false)).toBe(
      '1 file read, 2 searches, and 1 command'
    )
    expect(
      activitySummary([read, { ...search, status: 'running' }], true)
    ).toBe('Searching for needle')
  })

  it('keeps failed and stopped work visible', () => {
    expect(activitySummary([{ ...command, status: 'failed' }], false)).toBe(
      'Failed command pnpm test'
    )
    expect(activitySummary([{ ...command, status: 'stopped' }], false)).toBe(
      'Stopped command pnpm test'
    )
    expect(
      activitySummary([command, { ...command, status: 'failed' }], false)
    ).toBe('2 commands · 1 failed')
  })
})
