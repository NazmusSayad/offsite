import type { KeyboardEvent } from 'react'

export type EditorKey = 'save' | 'close' | 'open' | 'search' | 'preview'

export function editorKey(event: KeyboardEvent): EditorKey | null {
  if (!event.metaKey && !event.ctrlKey) {
    return null
  }
  const key = event.key.toLowerCase()
  if (key === 's') {
    return 'save'
  }
  if (key === 'w') {
    return 'close'
  }
  if (key === 'p' && !event.shiftKey) {
    return 'open'
  }
  if (key === 'f' && event.shiftKey) {
    return 'search'
  }
  if (key === 'v' && event.shiftKey) {
    return 'preview'
  }
  return null
}
