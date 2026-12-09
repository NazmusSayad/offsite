import {
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useEffect,
  useState,
} from 'react'
import { parentOf } from '@/features/files/explorer'
import type { Row } from '@/features/files/explorer-tree'
import { isMac } from '@/lib/utils'

export function useExplorerSelection(props: {
  container: RefObject<HTMLDivElement | null>
  rows: Row[]
  active: string | null
  expanded: string[]
  onOpen: (row: Row, focus: boolean) => void
  onToggle: (path: string) => void
  onRename: (row: Row) => void
  onDelete: (paths: string[]) => void
  onClipboard: (paths: string[], cut: boolean) => void
  onPaste: () => void
  onEscape: () => void
}) {
  const rows = props.rows
  const [selection, setSelection] = useState(
    props.active === null ? [] : [props.active]
  )
  const [focused, setFocused] = useState(props.active)
  const [anchor, setAnchor] = useState(props.active)
  const [revealed, setRevealed] = useState(props.active)

  if (revealed !== props.active) {
    setRevealed(props.active)
    if (props.active !== null) {
      pick(props.active)
    }
  }

  useEffect(() => {
    if (focused !== null) {
      props.container.current
        ?.querySelector(`[data-path="${CSS.escape(focused)}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    }
  }, [focused, props.container])

  function pick(path: string) {
    setSelection([path])
    setFocused(path)
    setAnchor(path)
  }

  function extend(path: string) {
    const from = rows.findIndex((row) => row.path === anchor)
    const to = rows.findIndex((row) => row.path === path)
    if (from === -1 || to === -1) {
      pick(path)
      return
    }
    setSelection(
      rows
        .slice(Math.min(from, to), Math.max(from, to) + 1)
        .map((row) => row.path)
    )
    setFocused(path)
  }

  function click(event: MouseEvent, row: Row) {
    if (event.shiftKey) {
      extend(row.path)
      return
    }
    if (event.metaKey || event.ctrlKey) {
      setSelection(
        selection.includes(row.path)
          ? selection.filter((path) => path !== row.path)
          : [...selection, row.path]
      )
      setFocused(row.path)
      setAnchor(row.path)
      return
    }
    pick(row.path)
    props.onOpen(row, false)
  }

  function move(event: KeyboardEvent, index: number) {
    const step = event.key === 'ArrowDown' ? 1 : -1
    const next =
      event.key === 'Home'
        ? rows.at(0)
        : event.key === 'End'
          ? rows.at(-1)
          : rows.at(Math.min(Math.max(index + step, 0), rows.length - 1))
    if (next !== undefined && event.shiftKey) {
      extend(next.path)
    }
    if (next !== undefined && !event.shiftKey) {
      pick(next.path)
    }
  }

  function keyDown(event: KeyboardEvent) {
    if (event.target instanceof HTMLInputElement) {
      return
    }
    const modifier = event.metaKey || event.ctrlKey
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
    const index = rows.findIndex((row) => row.path === focused)
    const row = index === -1 ? undefined : rows[index]
    const expanded = row !== undefined && props.expanded.includes(row.path)
    if (modifier && key === 'v') {
      event.preventDefault()
      props.onPaste()
      return
    }
    if (modifier && (key === 'c' || key === 'x') && selection.length > 0) {
      event.preventDefault()
      props.onClipboard(selection, key === 'x')
      return
    }
    if (key === 'Escape') {
      props.onEscape()
      return
    }
    if (isMac && modifier && key === 'ArrowDown' && row !== undefined) {
      event.preventDefault()
      props.onOpen(row, true)
      return
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
      event.preventDefault()
      move(event, index)
      return
    }
    if (row === undefined) {
      return
    }
    if (key === 'ArrowRight' && row.folder) {
      event.preventDefault()
      const child = rows.at(index + 1)
      if (!expanded) {
        props.onToggle(row.path)
      }
      if (expanded && child !== undefined && child.depth > row.depth) {
        pick(child.path)
      }
      return
    }
    if (key === 'ArrowLeft') {
      event.preventDefault()
      if (row.folder && expanded) {
        props.onToggle(row.path)
      }
      if ((!row.folder || !expanded) && parentOf(row.path) !== '') {
        pick(parentOf(row.path))
      }
      return
    }
    if (key === 'F2' || (isMac && key === 'Enter')) {
      event.preventDefault()
      props.onRename(row)
      return
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault()
      props.onOpen(row, key === 'Enter')
      return
    }
    if (key === 'Delete' || (isMac && modifier && key === 'Backspace')) {
      event.preventDefault()
      props.onDelete(selection.length > 0 ? selection : [row.path])
    }
  }

  return {
    selection,
    focused,
    clear: () => setSelection([]),
    pick,
    click,
    keyDown,
  }
}
