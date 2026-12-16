import type {
  Bookmark,
  BookmarkRef,
  BookmarkTarget,
} from '@offsite/core/bookmarks'
import type { CleanupState } from '@offsite/core/cleanup'
import type {
  Config,
  ConfigWithDefaults,
  LastPickedEffortForModel,
  LastMessageAtForAccount,
  LastPickedModelForProvider,
  SessionSettings,
} from '@offsite/core/config'
import type { WorktreeStage, WorktreeState } from '@offsite/core/git'
import type {
  Item,
  PermissionRequest,
  Prompt,
  OutboxPrompt,
} from '@offsite/core/items'
import type { Project, Worktree } from '@offsite/core/projects'
import type {
  Account,
  Capabilities,
  Provider,
  ProviderStatus,
  Usage,
} from '@offsite/core/providers'
import type { ServiceState } from '@offsite/core/service'
import type {
  SessionActivity,
  ContextUsage,
  Session,
} from '@offsite/core/sessions'
import type { TerminalTab } from '@offsite/core/terminal'
import { toast } from 'sonner'
import { createStore, type StoreApi, useStore as useZustand } from 'zustand'
import { ConnectionError } from '@/api/connection'
import { machineKey } from '@/api/machines'
import { logger } from '@/lib/log'
import { errorMessage } from '@/lib/utils'
import { outboxKey } from './outbox-items'
import { type Prefs, savePrefs } from './prefs'
import { applyTheme } from './theme'

const log = logger.withTag('ui')

export type Selection = {
  machine: string
  projectId: string
  worktreeId: string | null
  sessionId: string | null
  pending: string | null
}

export type Place = Pick<Selection, 'machine' | 'projectId' | 'worktreeId'>

// Browser-only position for an in-flight message. Never sent to the provider.
export type PendingPrompt = OutboxPrompt & { afterItemId?: string }
export type MachineOutboxPrompt = PendingPrompt & { machine: string }

export type SettingsPage =
  | 'General'
  | 'Editor'
  | 'Terminal'
  | 'Notifications'
  | 'Dictation'
  | 'Connection'
  | 'Machine'
  | 'Projects'
  | 'Claude'
  | 'Codex'
  | 'OpenCode'
  | 'Shortcuts'

export const providerPages: Record<Provider, SettingsPage> = {
  claude: 'Claude',
  codex: 'Codex',
  opencode: 'OpenCode',
}

export type Machine = {
  id: string
  addresses: string[]
  via: string | null
  status: 'connecting' | 'online' | 'offline' | 'unpaired'
  name: string
  hostname: string
  icon: string | null
  label: string | null
  pairedAt: number | null
  listId: string | null
  listName: string | null
  listAddresses: string[]
  config: Config | null
  lastPickedModelByProvider: LastPickedModelForProvider[] | null
  lastMessageAtByAccount: LastMessageAtForAccount[]
  lastPickedEffortByModel: LastPickedEffortForModel[]
  service: ServiceState | null
  cleanup: CleanupState | null
  configError: string | null
  system: Omit<ConfigWithDefaults, 'config'> | null
  claudeAccounts: Account[]
  codexAccounts: Account[]
  openCode: { available: boolean }
  openCodeChanges: number
  activity: Record<string, SessionActivity>
  providers: ProviderStatus[]
  terminals: TerminalTab[]
  bookmarks: BookmarkRef[]
  bookmarkList: Bookmark[] | null
  outbox: PendingPrompt[]
}

export type MachineProject = Project & { machine: string }

export type MachineWorktree = Worktree & { machine: string }

export type MachineSession = Session & { machine: string }

export type State = {
  machines: Machine[]
  sessions: MachineSession[]
  inactive: MachineSession[]
  inactiveTotal: number
  inactiveVersion: number
  projects: MachineProject[]
  worktrees: MachineWorktree[]
  prefs: Prefs
  paletteOpen: boolean
  hotkeyHints: boolean
  editor: {
    machine: string
    projectId: string
    worktreeId: string | null
    sessionId: string | null
  } | null
  exporting: MachineSession | null
  attaching: MachineSession | null
  removingWorktree: { machine: string; worktreeId: string } | null
  pairingFailure: string | null
  browserUpdate: boolean
  settingsOpen: boolean
  settingsPage: SettingsPage
  settingsAccount: string | null
  settingsListing: 'settings' | 'machine' | null
  settingsMachine: string | null
  usageOpen: boolean
  bookmarksOpen: boolean
  focus: BookmarkTarget | null
  usage: Record<string, Usage>
  generatingTitles: string[]
  selection: Selection | null
  view: number
  loaded: boolean
  items: Item[]
  earlier: Item[]
  before: number | null
  partial: string
  requests: PermissionRequest[]
  outbox: MachineOutboxPrompt[]
  settings: SessionSettings
  draft: Prompt | null
  replacing: Selection | null
  rewinding: { messageId: string; mode: 'all' | 'chat'; first: boolean } | null
  worktree: { name: string; base: string | null } | null
  worktreeStage: WorktreeStage | null
  worktreeState: {
    machine: string
    worktreeId: string
    state: WorktreeState
  } | null
  context: ContextUsage | null
  capabilities: Capabilities | null
  sentAt: number
}

let store: StoreApi<State>

export function createAppStore(initial: State) {
  store = createStore<State>()(() => initial)
}

export function subscribe(listener: () => void) {
  return store.subscribe(listener)
}

export function getState() {
  return store.getState()
}

export function useStore<T>(select: (state: State) => T) {
  return useZustand(store, select)
}

export function update(patch: Partial<State>) {
  store.setState(patch)
}

export function machineOf(state: State, id: string) {
  const machine = state.machines.find((item) => item.id === id)
  if (machine === undefined) {
    throw new Error(`unknown machine ${id}`)
  }
  return machine
}

export function projectOf(state: State, machine: string, projectId: string) {
  return state.projects.find(
    (item) => item.machine === machine && item.id === projectId
  )
}

export function worktreeOf(state: State, machine: string, worktreeId: string) {
  return state.worktrees.find(
    (item) => item.machine === machine && item.id === worktreeId
  )
}

export function placePathOf(
  state: State,
  machine: string,
  projectId: string,
  worktreeId: string | null
) {
  if (worktreeId === null) {
    return projectOf(state, machine, projectId)?.path
  }
  return worktreeOf(state, machine, worktreeId)?.path
}

export function defaultMachine(state: State) {
  return state.selection?.machine ?? state.machines.at(0)?.id ?? null
}

export function setMachine(id: string, patch: Partial<Machine>) {
  update({
    machines: getState().machines.map((item) =>
      item.id === id ? { ...item, ...patch } : item
    ),
  })
}

export function activityOf(
  machines: Machine[],
  machine: string,
  sessionId: string | null
) {
  if (sessionId === null) {
    return undefined
  }
  return machines.find((item) => item.id === machine)?.activity[sessionId]
}

export function threadState(
  activity: SessionActivity | undefined,
  unseen: boolean
) {
  const waiting = activity?.waiting === true
  const working =
    !waiting &&
    (activity?.running === true || activity?.holdsCompletion === true)
  return {
    waiting,
    working,
    done: !waiting && !working && unseen,
    busy:
      activity?.running === true ||
      Object.values(activity?.tasks ?? {}).includes('running'),
  }
}

export function selectedActivity(state: State) {
  const selection = state.selection
  if (selection === null) {
    return undefined
  }
  return activityOf(state.machines, selection.machine, selection.sessionId)
}

export function selectedRunning(state: State) {
  return selectedActivity(state)?.running === true
}

export function draftKey(selection: Selection) {
  if (selection.sessionId !== null) {
    return machineKey(selection.machine, selection.sessionId)
  }
  if (selection.pending !== null) {
    return machineKey(selection.machine, outboxKey(selection.pending))
  }
  return 'new'
}

export function setDraft(draft: Prompt | null) {
  update({ draft })
}

export function showPalette(paletteOpen: boolean) {
  update({ paletteOpen })
}

export function showEditor(editor: State['editor']) {
  update({ editor })
}

export function showExport(exporting: MachineSession | null) {
  update({ exporting })
}

export function showAttach(attaching: MachineSession | null) {
  update({ attaching })
}

export function showSettings(settingsOpen: boolean) {
  update({
    settingsOpen,
    paletteOpen: false,
    ...(settingsOpen && {
      settingsMachine: defaultMachine(getState()),
      settingsAccount: null,
      settingsListing: 'settings',
    }),
  })
}

export function showUsage(usageOpen: boolean) {
  update({ usageOpen, paletteOpen: false })
}

export function showBookmarks(bookmarksOpen: boolean) {
  update({ bookmarksOpen, paletteOpen: false })
}

export function showSettingsPage(settingsPage: SettingsPage) {
  update({
    settingsOpen: true,
    settingsPage,
    settingsAccount: null,
    settingsListing: null,
    paletteOpen: false,
    ...(!getState().settingsOpen && {
      settingsMachine: defaultMachine(getState()),
    }),
  })
}

export function showMachineSettings(settingsMachine: string) {
  update({
    settingsOpen: true,
    settingsPage: 'Connection',
    settingsMachine,
    settingsAccount: null,
    settingsListing: 'machine',
    paletteOpen: false,
  })
}

export function updatePrefs(prefs: Prefs) {
  update({ prefs })
  savePrefs(prefs)
  applyTheme()
}

export function showError(error: unknown) {
  if (error instanceof ConnectionError) {
    log.info('not showing a connection error:', error)
    return
  }
  log.warn('showing an error:', error)
  toast.error(errorMessage(error), { duration: 6000 })
}
