import {
  FRAME_INPUT,
  FRAME_REPLAY,
  FRAME_REPLY,
  type TerminalEvent,
  type TerminalLayout,
  type TerminalRequest,
  type TerminalPlace,
  type TerminalTab,
  terminalViewOf,
} from '@offsite/core/terminal'
import { call, isConnected, listen, sendFrame } from '@/api/connection'
import { loadGhostty } from '@/lib/ghostty/runtime'
import { type Progress, Terminal } from '@/lib/ghostty/terminal'
import { logger } from '@/lib/log'
import { router } from '@/lib/router'
import { openSession } from '@/lib/sessions'
import {
  getState as appState,
  machineOf,
  subscribe as subscribeApp,
} from '@/lib/store'
import {
  currentSearch,
  openPanel,
  rememberTerminal,
  replaceSearch,
  terminalPage,
  terminalPlace,
} from '@/lib/url'
import { errorMessage } from '@/lib/utils'
import { unseenAttention } from './attention'
import { applyStyle, loadSymbols, terminalOptions } from './config'
import { createSession } from './create-session'
import { keepPageOpen, showGroup } from './page'

const log = logger.withTag('terminal')

type State = {
  status: 'connecting' | 'active'
  failure: string | null
  loaded: boolean
  open: boolean
  instance: string | null
  layout: TerminalLayout
  ctrl: boolean
  titles: Record<number, string>
  progress: Record<number, Progress>
  alerts: number[]
  finding: number | null
}

function emptyTabState() {
  return { titles: {}, progress: {}, alerts: [], finding: null }
}

const encoder = new TextEncoder()
const sessions = new Map<number, Terminal>()
const awaitingReplay = new Set<number>()
const listeners = new Set<() => void>()
let state: State = {
  status: 'connecting',
  failure: null,
  loaded: false,
  open: false,
  instance: null,
  layout: { tabs: [], active: {} },
  ctrl: false,
  ...emptyTabState(),
}
let mounted: number | null = null
let machine: string | null = null
let attached = false
let tabRequested = false
let symbolsRequested = false

export async function startTerminal() {
  rememberTerminal()
  followUrl()
  router.history.subscribe(({ action }) => {
    if (action.type === 'PUSH' || action.type === 'REPLACE') {
      rememberTerminal()
    }
    followUrl()
  })
  try {
    await Promise.all([loadGhostty(), applyStyle(terminalConfig())])
    setState({ loaded: true })
  } catch (error) {
    log.error('could not start the terminal', error)
    setState({
      failure: errorMessage(error),
    })
    return
  }
  listen({
    close: (origin) => {
      if (origin === machine) {
        setState({ status: 'connecting' })
      }
    },
    terminal: (origin, event) => {
      if (origin !== machine) {
        return
      }
      handle(event)
    },
    frame: (origin, frame) => {
      if (origin === machine) {
        receiveFrame(frame)
      }
    },
  })
  followSelection()
  router.history.subscribe(followSelection)
  router.history.subscribe(keepPageOpen)
  document.addEventListener('visibilitychange', () => setState({}))
  window.addEventListener('focus', () => {
    setState({})
    if (mounted !== null) {
      reportSize(mounted, getSession(mounted))
    }
  })
  window.addEventListener('blur', () => setState({}))
  let previous = appState().prefs
  let previousIdentity = identity()
  subscribeApp(() => {
    followSelection()
    const next = appState().prefs
    const nextIdentity = identity()
    const changed =
      next.theme !== previous.theme ||
      next.terminal !== previous.terminal ||
      nextIdentity !== previousIdentity
    previous = next
    previousIdentity = nextIdentity
    if (changed) {
      void applyConfig()
    }
  })
  selectLinkedTab()
}

function followSelection() {
  const target = terminalPage() ?? appState().selection?.machine ?? null
  if (target !== machine) {
    if (machine !== null && attached) {
      send({ type: 'detach' })
    }
    sync([])
    awaitingReplay.clear()
    machine = target
    attached = false
    setState({
      status: 'connecting',
      instance: null,
      layout: { tabs: [], active: {} },
      ...emptyTabState(),
    })
  }
  if (machine === null) {
    return
  }
  const online = machineOf(appState(), machine).status === 'online'
  if (online && !attached) {
    attached = true
    send({ type: 'attach' })
  }
  if (!online) {
    attached = false
  }
}

function identity() {
  if (machine === null) {
    return null
  }
  return (
    machineOf(appState(), machine).config?.terminal.behavior.terminalIdentity ??
    null
  )
}

export function currentOptions() {
  if (machine === null) {
    throw new Error('the terminal has no machine')
  }
  const target = machineOf(appState(), machine)
  if (target.config === null || target.system === null) {
    throw new Error(`${target.name} is not connected`)
  }
  return terminalOptions(
    terminalConfig(),
    target.config.terminal.behavior.terminalIdentity
  )
}

export function terminalMachine() {
  if (machine === null) {
    throw new Error('the terminal has no machine')
  }
  return machine
}

export function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getState() {
  return state
}

export function setState(next: Partial<State>) {
  state = { ...state, ...next }
  state = { ...state, ...unseenAttention((id) => sessions.has(id)) }
  for (const listener of listeners) {
    listener()
  }
}

export function terminalConfig() {
  return appState().prefs.terminal
}

export function currentView() {
  const selection = appState().selection
  const place = terminalPage() === null ? selection : terminalPlace()
  if (place === null) {
    return null
  }
  const view = terminalViewOf(place)
  return {
    place: { projectId: place.projectId, worktreeId: place.worktreeId },
    view,
    tabs: viewTabs(state.layout, view),
    tabId: state.layout.active[view] ?? null,
  }
}

export function viewTabs(layout: TerminalLayout, view: string) {
  return layout.tabs.filter((tab) => tabView(tab) === view)
}

export function tabView(tab: TerminalTab) {
  return terminalViewOf(tab)
}

export function findTab(id: number) {
  return state.layout.tabs.find((tab) => tab.id === id)
}

export function tabTitle(tab: TerminalTab) {
  return (tab.customName ?? state.titles[tab.id]) || 'Terminal'
}

export function machineTabTitle(target: string, tab: TerminalTab) {
  return target === machine ? tabTitle(tab) : (tab.customName ?? 'Terminal')
}

export function machineTabAlerted(target: string, id: number) {
  return target === machine && state.alerts.includes(id)
}

export function setOpen(open: boolean) {
  if (open) {
    requestTab()
    openPanel({ bottom: 'terminal' })
    return
  }
  if (router.history.location.state.layer === 'overlay') {
    router.history.back()
    return
  }
  replaceSearch({ bottom: undefined })
}

export function requestTab() {
  if (!state.open) {
    tabRequested = true
  }
}

export function showProject(place: TerminalPlace) {
  const requested = tabRequested
  tabRequested = false
  if (viewTabs(state.layout, terminalViewOf(place)).length > 0) {
    return
  }
  if (requested) {
    send({
      type: 'createTab',
      projectId: place.projectId,
      worktreeId: place.worktreeId,
    })
    return
  }
  setOpen(false)
}

function followUrl() {
  const open = currentSearch().bottom === 'terminal' || terminalPage() !== null
  if (open !== state.open) {
    setState({ open })
  }
}

export function showTab(target: string, place: TerminalPlace, tabId: number) {
  if (place.projectId === null) {
    showGroup(target, place)
  } else {
    const selection = appState().selection
    if (
      selection?.machine !== target ||
      selection.projectId !== place.projectId ||
      selection.worktreeId !== place.worktreeId
    ) {
      openSession({
        machine: target,
        projectId: place.projectId,
        worktreeId: place.worktreeId,
        sessionId: null,
        pending: null,
      })
    }
    setOpen(true)
  }
  sendTo(target, { type: 'select', view: terminalViewOf(place), tabId })
}

export function send(request: TerminalRequest) {
  if (machine === null) {
    return
  }
  sendTo(machine, request)
}

export function sendTo(target: string, request: TerminalRequest) {
  if (!isConnected(target)) {
    return
  }
  call(target, 'terminal', request).catch((error: unknown) =>
    log.error('terminal request failed', error)
  )
}

export function sendInput(id: number, data: string | Uint8Array) {
  if (machine === null) {
    return
  }
  sendFrame(
    machine,
    FRAME_INPUT,
    id,
    typeof data === 'string' ? encoder.encode(data) : data
  )
}

export function sendReply(id: number, data: string) {
  if (machine === null) {
    return
  }
  sendFrame(machine, FRAME_REPLY, id, encoder.encode(data))
}

export function toggleCtrl() {
  setState({ ctrl: !state.ctrl })
}

function receiveFrame(frame: { kind: number; id: number; data: Uint8Array }) {
  const terminal = sessions.get(frame.id)
  if (!terminal) {
    return
  }
  const replay = frame.kind === FRAME_REPLAY
  const awaited = replay && awaitingReplay.delete(frame.id)
  if (awaited) {
    terminal.reset()
  }
  terminal.write(frame.data, replay)
  if (awaited && awaitingReplay.size === 0) {
    setState({ status: 'active' })
  }
}

function handle(message: TerminalEvent) {
  const restarted =
    message.type === 'active' && message.instance !== state.instance
  if (restarted) {
    sync([])
  }
  sync(message.layout.tabs)
  if (message.type === 'active') {
    awaitingReplay.clear()
    sessions.forEach((terminal, id) => {
      awaitingReplay.add(id)
      if (terminal.element.isConnected) {
        reportSize(id, terminal)
      }
    })
    setState({
      ...(restarted && {
        instance: message.instance,
        ...emptyTabState(),
      }),
      status: awaitingReplay.size === 0 ? 'active' : 'connecting',
      layout: message.layout,
    })
    keepPageOpen()
    return
  }
  for (const id of awaitingReplay) {
    if (!sessions.has(id)) {
      awaitingReplay.delete(id)
    }
  }
  const selection = appState().selection
  const view = selection === null ? null : terminalViewOf(selection)
  const closedLastTab =
    view !== null &&
    viewTabs(state.layout, view).length > 0 &&
    viewTabs(message.layout, view).length === 0
  setState({
    status: awaitingReplay.size === 0 ? 'active' : 'connecting',
    layout: message.layout,
  })
  if (closedLastTab && state.open) {
    setOpen(false)
  }
  keepPageOpen()
}

function sync(tabs: TerminalTab[]) {
  const ids = new Set(tabs.map((tab) => tab.id))
  sessions.forEach((terminal, id) => {
    if (ids.has(id)) {
      return
    }
    terminal.dispose()
    sessions.delete(id)
  })
  for (const id of ids) {
    if (!sessions.has(id)) {
      sessions.set(id, createSession(id))
    }
  }
}

function reportSize(id: number, terminal: Terminal) {
  send({
    type: 'resize',
    id,
    cols: terminal.cols,
    rows: terminal.rows,
    width: terminal.pixelWidth,
    height: terminal.pixelHeight,
  })
}

export function getSession(id: number) {
  const session = sessions.get(id)
  if (!session) {
    throw new Error(`terminal ${id} does not exist`)
  }
  return session
}

export function mount(id: number, container: HTMLElement) {
  const terminal = getSession(id)
  if (!symbolsRequested) {
    symbolsRequested = true
    loadSymbols(terminalConfig()).then(
      () => {
        const options = currentOptions()
        for (const session of sessions.values()) {
          session.setOptions(options)
        }
      },
      (error: unknown) =>
        log.error('could not load the terminal symbols', error)
    )
  }
  container.append(terminal.element)
  terminal.fit()
  for (const other of sessions.values()) {
    other.presize(terminal.cols, terminal.rows)
  }
  mounted = id
  reportSize(id, terminal)
  terminal.focus()
  return () => {
    const focused = terminal.element.contains(document.activeElement)
    terminal.element.remove()
    if (focused) {
      document.querySelector<HTMLElement>('[data-composer]')?.focus()
    }
    if (mounted === id) {
      mounted = null
    }
  }
}

async function applyConfig() {
  await applyStyle(terminalConfig())
  if (sessions.size > 0) {
    const options = currentOptions()
    for (const terminal of sessions.values()) {
      terminal.setOptions(options)
    }
  }
  setState({})
}

function selectLinkedTab() {
  const search = currentSearch()
  const page = terminalPage()
  const target = page ?? search.machine
  const place =
    page === null
      ? search.project === undefined
        ? undefined
        : { projectId: search.project, worktreeId: search.worktree ?? null }
      : { projectId: null, worktreeId: null }
  const tabId = search.terminal
  if (target === undefined || place === undefined || tabId === undefined) {
    return
  }
  replaceSearch({ terminal: undefined })
  const unsubscribe = subscribe(() => {
    if (state.status !== 'active' || machine !== target) {
      return
    }
    unsubscribe()
    showTab(target, place, Number(tabId))
  })
}
