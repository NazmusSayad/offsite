import {
  type Dispatch,
  type DragEvent,
  type SetStateAction,
  useRef,
  useState,
} from 'react'
import { parentOf } from '@/features/files/explorer'
import { droppedEntries } from '@/features/files/explorer-upload'
import { isMac } from '@/lib/utils'

const EXPAND_DELAY = 800

type Drop = {
  folder: string
  paths: string[] | null
  entries: (FileSystemEntry | File)[]
  copy: boolean
}

export function useExplorerDrag(props: {
  expanded: string[]
  onExpanded: Dispatch<SetStateAction<string[]>>
  onDrop: (drop: Drop) => void
}) {
  const [target, setTarget] = useState<string | null>(null)
  const dragged = useRef<string[] | null>(null)
  const hovered = useRef<{ path: string; timer: number } | null>(null)

  function folderOf(event: DragEvent) {
    const element =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-path]')
        : null
    const path = element?.dataset.path ?? ''
    const folder =
      element === null || element.dataset.folder === 'true'
        ? path
        : parentOf(path)
    const paths = dragged.current
    if (paths === null) {
      return event.dataTransfer.types.includes('Files') ? folder : null
    }
    if (
      paths.some((item) => folder === item || folder.startsWith(`${item}/`)) ||
      (!copying(event) && paths.every((item) => parentOf(item) === folder))
    ) {
      return null
    }
    return folder
  }

  function hover(path: string | null) {
    if (hovered.current?.path === path) {
      return
    }
    window.clearTimeout(hovered.current?.timer)
    hovered.current =
      path === null || props.expanded.includes(path)
        ? null
        : {
            path,
            timer: window.setTimeout(
              () => props.onExpanded((current) => [...current, path]),
              EXPAND_DELAY
            ),
          }
  }

  function end() {
    dragged.current = null
    setTarget(null)
    hover(null)
  }

  return {
    target,
    start: (event: DragEvent, paths: string[]) => {
      dragged.current = paths
      event.dataTransfer.effectAllowed = 'copyMove'
      event.dataTransfer.setData('text/plain', paths.join('\n'))
    },
    end,
    treeProps: {
      onDragOver: (event: DragEvent) => {
        const folder = folderOf(event)
        const element =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>('[data-folder="true"]')
            : null
        hover(element?.dataset.path ?? null)
        setTarget(folder)
        if (folder === null) {
          return
        }
        event.preventDefault()
        event.dataTransfer.dropEffect =
          dragged.current === null || copying(event) ? 'copy' : 'move'
      },
      onDragLeave: (event: DragEvent) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setTarget(null)
          hover(null)
        }
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault()
        const folder = folderOf(event)
        const drop = {
          paths: dragged.current,
          entries: droppedEntries(event.dataTransfer),
          copy: copying(event),
        }
        end()
        if (folder !== null) {
          props.onDrop({ ...drop, folder })
        }
      },
    },
  }
}

function copying(event: DragEvent) {
  return isMac ? event.altKey : event.ctrlKey
}
