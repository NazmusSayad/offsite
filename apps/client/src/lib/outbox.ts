import type { PromptDelivery } from '@offsite/core/config'
import type { Prompt, OutboxPrompt } from '@offsite/core/items'
import { machineKey } from '@/api/machines'
import { editDraft } from '@/features/composer/drafts'
import type { UserItem } from '@/features/transcript/timeline'
import { randomId } from '@/lib/utils'
import { openSession } from './sessions'
import {
  activityOf,
  getState,
  type Machine,
  type MachineSession,
  type PendingPrompt,
  type Selection,
  setMachine,
  type State,
  update,
} from './store'

const PREFIX = 'outbox:'
const none: PendingPrompt[] = []
const startedChats = new Map<string, string>()

export function receiveOutbox(machine: string, outbox: OutboxPrompt[]) {
  const state = getState()
  const local = state.outbox
  const savedIds = new Set(outbox.map((item) => item.id))
  const left = local.filter(
    (item) => item.machine !== machine || !savedIds.has(item.id)
  )
  // Replace the local copy and the machine snapshot in one notification.
  // Publishing them separately briefly gives the virtual list duplicate keys.
  update({
    outbox: left.length === local.length ? local : left,
    machines: state.machines.map((entry) => {
      if (entry.id !== machine) {
        return entry
      }
      const previous = new Map(
        [
          ...entry.outbox,
          ...local.filter((item) => item.machine === machine),
        ].map((item) => [item.id, item])
      )
      return {
        ...entry,
        outbox: outbox.map((item) => {
          const afterItemId = previous.get(item.id)?.afterItemId
          return afterItemId &&
            item.status !== 'queued' &&
            item.status !== 'failed'
            ? { ...item, afterItemId }
            : item
        }),
      }
    }),
  })
  const received = local.find(
    (item) =>
      item.machine === machine &&
      item.sessionId === null &&
      !left.includes(item)
  )
  if (received !== undefined) {
    editDraft('new', (current) => ({
      ...current,
      text: '',
      images: [],
      files: [],
    }))
  }
  const selection = getState().selection
  if (selection === null || selection.machine !== machine) {
    return
  }
  if (selection.sessionId === null && selection.pending === null) {
    if (
      received !== undefined &&
      received.projectId === selection.projectId &&
      received.worktreeId === selection.worktreeId
    ) {
      update({ selection: { ...selection, pending: received.id } })
    }
    return
  }
  if (selection.pending === null) {
    return
  }
  const saved = outbox.find((item) => item.id === selection.pending)
  if (saved === undefined) {
    openSession({ ...selection, pending: null }, null, true)
    return
  }
  if (saved.sessionId !== null) {
    openSession(
      {
        machine,
        projectId: saved.projectId,
        worktreeId: saved.worktreeId,
        sessionId: saved.sessionId,
        pending: null,
      },
      null,
      true
    )
  }
}

export function moveStartedPrompt(
  machine: string,
  id: string,
  sessionId: string,
  place: { projectId: string; worktreeId: string | null }
) {
  startedChats.set(machineKey(machine, sessionId), `${PREFIX}${id}`)
  const saved =
    getState().machines.find((item) => item.id === machine)?.outbox ?? none
  setMachine(machine, {
    outbox: saved.map((item) =>
      item.id === id
        ? {
            ...item,
            sessionId,
            projectId: place.projectId,
            worktreeId: place.worktreeId,
          }
        : item
    ),
  })
}

export function addToOutbox(
  selection: Selection,
  prompt: Prompt,
  delivery: PromptDelivery,
  status: 'active' | 'snoozed' | null
) {
  const state = getState()
  const id = randomId()
  const afterItemId =
    state.settings.provider === 'codex' &&
    selection.sessionId !== null &&
    selection === state.selection &&
    state.loaded &&
    delivery === 'steer'
      ? state.items.filter((item) => item.parent === null).at(-1)?.id
      : undefined
  update({
    outbox: [
      ...state.outbox,
      {
        id,
        afterItemId,
        machine: selection.machine,
        projectId: selection.projectId,
        worktreeId: selection.worktreeId,
        sessionId: selection.sessionId,
        provider: state.settings.provider,
        prompt,
        status:
          delivery === 'queue' &&
          activityOf(state.machines, selection.machine, selection.sessionId)
            ?.running === true
            ? 'queued'
            : 'sending',
        sessionStatus: status === 'snoozed' ? 'snoozed' : 'active',
        createdAt: Date.now(),
      },
    ],
  })
  return id
}

export function takeFromOutbox(id: string) {
  const local = getState().outbox
  update({ outbox: local.filter((item) => item.id !== id) })
  return local.find((item) => item.id === id)
}

export function savedOutbox(state: State) {
  return (
    state.machines.find((machine) => machine.id === state.selection?.machine)
      ?.outbox ?? none
  )
}

export function selectedPrompts(state: State): PendingPrompt[] {
  const selection = state.selection
  if (selection === null) {
    return []
  }
  const prompts = [
    ...(state.loaded ? savedOutbox(state) : []),
    ...state.outbox.filter((item) => item.machine === selection.machine),
  ]
  if (selection.sessionId !== null) {
    return prompts.filter((item) => item.sessionId === selection.sessionId)
  }
  if (selection.pending !== null) {
    return prompts.filter((item) => item.id === selection.pending)
  }
  return []
}

export function startingThread(state: State) {
  return state.outbox.some((item) => item.sessionId === null)
}

export function outboxItems(prompts: OutboxPrompt[]) {
  return prompts
    .filter((item) => item.status !== 'queued')
    .map((item): UserItem => ({
      id: `${PREFIX}${item.id}`,
      parent: null,
      time: null,
      kind: 'user',
      text: item.prompt.text,
      images: item.prompt.images,
      format: 'text',
    }))
}

export function outboxId(item: UserItem) {
  return item.id.startsWith(PREFIX) ? item.id.slice(PREFIX.length) : null
}

export function outboxChats(machines: Machine[]) {
  return machines
    .flatMap((machine) =>
      machine.outbox.map((item) => ({ ...item, machine: machine.id }))
    )
    .filter((item) => item.sessionId === null)
    .map((item): MachineSession => ({
      machine: item.machine,
      id: `${PREFIX}${item.id}`,
      provider: item.provider,
      title: item.prompt.text === '' ? 'New thread' : item.prompt.text,
      projectId: item.projectId,
      worktreeId: item.worktreeId,
      branch: null,
      updatedAt: item.createdAt,
      status: item.sessionStatus,
      unread: false,
    }))
}

export function chatKey(chat: Pick<MachineSession, 'machine' | 'id'>) {
  return machineKey(
    chat.machine,
    startedChats.get(machineKey(chat.machine, chat.id)) ?? chat.id
  )
}

export function chatSessionId(id: string) {
  return id.startsWith(PREFIX) ? null : id
}

export function chatPending(id: string) {
  return id.startsWith(PREFIX) ? id.slice(PREFIX.length) : null
}

export function chatSelection(
  chat: Pick<MachineSession, 'machine' | 'projectId' | 'worktreeId' | 'id'>
): Selection {
  const place = {
    machine: chat.machine,
    projectId: chat.projectId,
    worktreeId: chat.worktreeId,
  }
  if (chat.id.startsWith(PREFIX)) {
    return { ...place, sessionId: null, pending: chat.id.slice(PREFIX.length) }
  }
  return { ...place, sessionId: chat.id, pending: null }
}

export function chatSelected(
  selection: Selection | null,
  session: MachineSession
) {
  const target = chatSelection(session)
  return (
    selection !== null &&
    selection.machine === target.machine &&
    selection.sessionId === target.sessionId &&
    selection.pending === target.pending
  )
}

export function pendingTitle(state: State) {
  const pending = state.selection?.pending ?? null
  if (pending === null) {
    return null
  }
  return (
    outboxChats(state.machines).find(
      (chat) => chat.id === `${PREFIX}${pending}`
    )?.title ?? null
  )
}

export function notSent(state: State, session: MachineSession) {
  return state.machines.some(
    (machine) =>
      machine.id === session.machine &&
      machine.outbox.some(
        (item) =>
          item.status === 'failed' &&
          (item.sessionId === session.id ||
            `${PREFIX}${item.id}` === session.id)
      )
  )
}
