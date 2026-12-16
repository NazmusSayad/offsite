import { getState, update } from '@/lib/store'

const DELTA_DELAY = 50

let pendingDelta: {
  machine: string
  sessionId: string
  itemId?: string
  text: string
} | null = null

export function queueDelta(
  machine: string,
  sessionId: string,
  text: string,
  itemId?: string
) {
  const selection = getState().selection
  if (selection?.machine !== machine || selection.sessionId !== sessionId) {
    return
  }
  if (
    pendingDelta !== null &&
    (pendingDelta.machine !== machine ||
      pendingDelta.sessionId !== sessionId ||
      pendingDelta.itemId !== itemId)
  ) {
    flushDelta()
  }
  if (pendingDelta === null) {
    pendingDelta = { machine, sessionId, itemId, text: '' }
    setTimeout(flushDelta, DELTA_DELAY)
  }
  pendingDelta.text += text
}

export function flushDelta() {
  if (pendingDelta === null) {
    return
  }
  const delta = pendingDelta
  pendingDelta = null
  const state = getState()
  if (
    state.selection?.machine === delta.machine &&
    state.selection.sessionId === delta.sessionId
  ) {
    if (delta.itemId === undefined) {
      update({ partial: state.partial + delta.text })
      return
    }
    update({
      items: state.items.map((item) =>
        item.id === delta.itemId && item.kind === 'assistant' && item.streaming
          ? { ...item, text: item.text + delta.text }
          : item
      ),
    })
  }
}
