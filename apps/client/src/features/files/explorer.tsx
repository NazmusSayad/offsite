import {
  ChevronsDownUpIcon,
  FileAddIcon,
  FolderAddIcon,
  RefreshCwIcon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useMemo,
  useRef,
  useState,
} from 'react'
import { call } from '@/api/connection'
import { AlertDialog, AlertDialogContent } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { DeletePrompt } from '@/features/files/explorer-delete'
import { ExplorerMenu } from '@/features/files/explorer-menu'
import { ExplorerInput, ExplorerRow } from '@/features/files/explorer-row'
import {
  buildTree,
  outermost,
  type Row,
  visibleRows,
  withAncestors,
} from '@/features/files/explorer-tree'
import { uploadEntries } from '@/features/files/explorer-upload'
import { useExplorerDrag } from '@/features/files/use-explorer-drag'
import { useExplorerEntries } from '@/features/files/use-explorer-entries'
import { useExplorerSelection } from '@/features/files/use-explorer-selection'
import { showError } from '@/lib/store'
import { cn, touch } from '@/lib/utils'

export type Entry = { path: string; folder: boolean }

export type Editing =
  | { kind: 'create'; parent: string; folder: boolean }
  | { kind: 'rename'; path: string; folder: boolean }

export function Explorer(props: {
  machine: string
  projectId: string
  worktreeId: string | null
  root: string
  header: ReactNode
  expanded: string[]
  onExpanded: Dispatch<SetStateAction<string[]>>
  active: string | null
  onOpen: (path: string, focus: boolean) => void
  onPreview: (path: string) => void
  onRenamed: (from: string, to: string) => void
  onDeleted: (path: string) => void
  onFindInFolder: (folder: string) => void
}) {
  const place = {
    machine: props.machine,
    projectId: props.projectId,
    worktreeId: props.worktreeId,
  }
  const listing = useExplorerEntries(
    props.machine,
    props.projectId,
    props.worktreeId
  )
  const entries = listing.entries
  const [menu, setMenu] = useState<Entry>({ path: '', folder: true })
  const [editing, setEditing] = useState<Editing | null>(null)
  const [deleting, setDeleting] = useState<{
    entries: Entry[]
    open: boolean
  } | null>(null)
  const [clipboard, setClipboard] = useState<{
    paths: string[]
    cut: boolean
  } | null>(null)
  const container = useRef<HTMLDivElement>(null)
  const uploader = useRef<HTMLInputElement>(null)
  const uploadFolder = useRef('')
  const pending = useRef<(() => void) | null>(null)
  const pressed = useRef<EventTarget | null>(null)
  const tree = useMemo(
    () => buildTree(entries?.files ?? [], entries?.folders ?? []),
    [entries]
  )
  const rows = useMemo(
    () => visibleRows(tree, new Set(props.expanded)),
    [tree, props.expanded]
  )
  const folders = useMemo(() => new Set(entries?.folders), [entries])
  const selected = useExplorerSelection({
    container,
    rows,
    active: props.active,
    expanded: props.expanded,
    onOpen: open,
    onToggle: toggle,
    onRename: (row) =>
      setEditing({ kind: 'rename', path: row.path, folder: row.folder }),
    onDelete: (paths) => setDeleting({ entries: entriesOf(paths), open: true }),
    onClipboard: (paths, cut) => setClipboard({ paths, cut }),
    onPaste: () => paste(target),
    onEscape: () => {
      if (clipboard?.cut === true) {
        setClipboard(null)
      }
    },
  })
  const selection = selected.selection
  const focused = selected.focused
  const target =
    focused === null ? '' : folders.has(focused) ? focused : parentOf(focused)
  const dragging = useExplorerDrag({
    expanded: props.expanded,
    onExpanded: props.onExpanded,
    onDrop: (drop) => {
      expand(drop.folder)
      const paths = drop.paths
      void run(() =>
        paths === null
          ? uploadEntries(place, drop.entries, drop.folder)
          : drop.copy
            ? copy(paths, drop.folder)
            : move(paths, drop.folder)
      )
    },
  })
  const dropTarget = dragging.target

  function entriesOf(paths: string[]) {
    return paths.map((path) => ({ path, folder: folders.has(path) }))
  }

  function toggle(path: string) {
    props.onExpanded((current) =>
      current.includes(path)
        ? current.filter((item) => item !== path)
        : [...current, path]
    )
  }

  function expand(folder: string) {
    props.onExpanded((current) => withAncestors(current, folder))
  }

  function open(row: Row, focus: boolean) {
    if (row.folder) {
      toggle(row.path)
      return
    }
    props.onOpen(row.path, focus)
  }

  function showMenu(target: EventTarget | null) {
    const element =
      target instanceof Element
        ? target.closest<HTMLElement>('[data-path]')
        : null
    const entry =
      element === null
        ? { path: '', folder: true }
        : {
            path: element.dataset.path ?? '',
            folder: element.dataset.folder === 'true',
          }
    setMenu(entry)
    if (entry.path !== '' && !selection.includes(entry.path)) {
      selected.pick(entry.path)
    }
  }

  function startCreate(parent: string, folder: boolean) {
    expand(parent)
    setEditing({ kind: 'create', parent, folder })
  }

  function stopEditing() {
    setEditing(null)
    if (container.current?.contains(document.activeElement) === true) {
      container.current.focus()
    }
  }

  async function run(task: () => Promise<unknown>) {
    try {
      await task()
    } catch (caught) {
      showError(caught)
    }
    listing.refresh()
  }

  async function commit(value: string) {
    if (editing === null) {
      return
    }
    stopEditing()
    const name = value.trim()
    if (name === '') {
      return
    }
    await run(async () => {
      if (editing.kind === 'create') {
        const path = childPath(editing.parent, name)
        await call(props.machine, 'files.create', {
          projectId: props.projectId,
          worktreeId: props.worktreeId,
          path,
          folder: editing.folder,
        })
        if (editing.folder) {
          props.onExpanded((current) => [...current, path])
        }
        if (!editing.folder) {
          props.onOpen(path, true)
        }
      }
      if (editing.kind === 'rename' && name !== baseName(editing.path)) {
        const to = childPath(parentOf(editing.path), name)
        await call(props.machine, 'files.rename', {
          projectId: props.projectId,
          worktreeId: props.worktreeId,
          path: editing.path,
          to,
        })
        props.onRenamed(editing.path, to)
        selected.pick(to)
      }
    })
  }

  async function move(paths: string[], folder: string) {
    for (const path of outermost(paths)) {
      const to = childPath(folder, baseName(path))
      if (to !== path) {
        await call(props.machine, 'files.rename', {
          projectId: props.projectId,
          worktreeId: props.worktreeId,
          path,
          to,
        })
        props.onRenamed(path, to)
      }
    }
  }

  async function copy(paths: string[], folder: string) {
    for (const path of outermost(paths)) {
      await call(props.machine, 'files.copy', {
        projectId: props.projectId,
        worktreeId: props.worktreeId,
        path,
        folder,
      })
    }
  }

  function paste(folder: string) {
    if (clipboard === null) {
      return
    }
    if (clipboard.cut) {
      setClipboard(null)
    }
    expand(folder)
    void run(() =>
      clipboard.cut
        ? move(clipboard.paths, folder)
        : copy(clipboard.paths, folder)
    )
  }

  function remove(items: Entry[]) {
    selected.clear()
    void run(async () => {
      for (const path of outermost(items.map((item) => item.path))) {
        await call(props.machine, 'files.delete', {
          projectId: props.projectId,
          worktreeId: props.worktreeId,
          path,
        })
        props.onDeleted(path)
      }
    })
  }

  function input(depth: number, folder: boolean, initial: string) {
    return (
      <ExplorerInput
        key="input"
        depth={depth}
        folder={folder}
        initial={initial}
        onCommit={(value) => void commit(value)}
        onCancel={stopEditing}
      />
    )
  }

  function row(item: Row) {
    if (editing?.kind === 'rename' && editing.path === item.path) {
      return input(item.depth, item.folder, baseName(item.path))
    }
    return (
      <ExplorerRow
        key={item.path}
        row={item}
        open={item.folder && props.expanded.includes(item.path)}
        selected={selection.includes(item.path)}
        focused={item.path === focused}
        cut={clipboard?.cut === true && clipboard.paths.includes(item.path)}
        dropping={
          dropTarget !== null &&
          dropTarget !== '' &&
          (item.path === dropTarget || item.path.startsWith(`${dropTarget}/`))
        }
        draggable={editing === null && !touch.matches}
        onClick={(event) => selected.click(event, item)}
        onDragStart={(event) => {
          if (!selection.includes(item.path)) {
            selected.pick(item.path)
          }
          dragging.start(
            event,
            selection.includes(item.path) ? selection : [item.path]
          )
        }}
        onDragEnd={dragging.end}
      />
    )
  }

  return (
    <div className="bg-sidebar flex h-full min-h-0 flex-col">
      <div className="text-sidebar-foreground border-sidebar-border flex h-9 shrink-0 items-center gap-0.5 border-b px-1.5">
        {props.header}
        <Button
          size="icon-micro"
          variant="ghost"
          title="New File…"
          aria-label="New File"
          onClick={() => startCreate(target, false)}
        >
          <HugeiconsIcon icon={FileAddIcon} className="size-4" />
        </Button>
        <Button
          size="icon-micro"
          variant="ghost"
          title="New Folder…"
          aria-label="New Folder"
          onClick={() => startCreate(target, true)}
        >
          <HugeiconsIcon icon={FolderAddIcon} className="size-4" />
        </Button>
        <Button
          size="icon-micro"
          variant="ghost"
          title="Refresh Explorer"
          aria-label="Refresh Explorer"
          onClick={listing.refresh}
        >
          <HugeiconsIcon icon={RefreshCwIcon} className="size-4" />
        </Button>
        <Button
          size="icon-micro"
          variant="ghost"
          title="Collapse Folders in Explorer"
          aria-label="Collapse Folders in Explorer"
          onClick={() => props.onExpanded([])}
        >
          <HugeiconsIcon icon={ChevronsDownUpIcon} className="size-4" />
        </Button>
      </div>
      <ContextMenu
        onOpenChange={(open) => {
          if (open) {
            showMenu(pressed.current)
          }
        }}
      >
        <ContextMenuTrigger asChild>
          <div
            ref={container}
            role="tree"
            aria-label="Files"
            aria-multiselectable
            tabIndex={0}
            className={cn(
              'group/tree min-h-0 flex-1 overflow-y-auto pb-6 outline-none',
              dropTarget === '' && 'bg-primary/15'
            )}
            onKeyDown={selected.keyDown}
            onPointerDown={(event) => {
              pressed.current = event.target
            }}
            onContextMenu={(event) => {
              pressed.current = event.target
            }}
            {...dragging.treeProps}
          >
            {listing.error !== null && (
              <p className="text-muted-foreground p-4 text-xs wrap-anywhere">
                {listing.error}
              </p>
            )}
            {listing.error === null && entries === null && (
              <p className="text-muted-foreground p-4 text-xs">Loading…</p>
            )}
            {editing?.kind === 'create' &&
              editing.parent === '' &&
              input(0, editing.folder, '')}
            {entries !== null &&
              rows.flatMap((item) => [
                row(item),
                editing?.kind === 'create' &&
                  item.folder &&
                  editing.parent === item.path &&
                  input(item.depth + 1, editing.folder, ''),
              ])}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent
          className="min-w-52"
          onCloseAutoFocus={(event) => {
            if (pending.current === null) {
              return
            }
            event.preventDefault()
            pending.current()
            pending.current = null
          }}
        >
          <ExplorerMenu
            machine={props.machine}
            projectId={props.projectId}
            worktreeId={props.worktreeId}
            root={props.root}
            entry={menu}
            selection={entriesOf(selection)}
            canPaste={clipboard !== null}
            onPending={(action) => {
              pending.current = action
            }}
            onPreview={props.onPreview}
            onCreate={startCreate}
            onEdit={setEditing}
            onDelete={(items) => setDeleting({ entries: items, open: true })}
            onClipboard={(paths, cut) => setClipboard({ paths, cut })}
            onPaste={paste}
            onUpload={(folder) => {
              uploadFolder.current = folder
              uploader.current?.click()
            }}
            onFindInFolder={props.onFindInFolder}
          />
        </ContextMenuContent>
      </ContextMenu>
      <input
        ref={uploader}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          const folder = uploadFolder.current
          event.target.value = ''
          expand(folder)
          void run(() => uploadEntries(place, files, folder))
        }}
      />
      <AlertDialog
        open={deleting?.open === true}
        onOpenChange={(value) => {
          if (!value && deleting !== null) {
            setDeleting({ ...deleting, open: false })
          }
        }}
      >
        <AlertDialogContent>
          <DeletePrompt
            entries={deleting?.entries ?? []}
            onConfirm={() => {
              if (deleting !== null) {
                remove(deleting.entries)
              }
            }}
          />
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function childPath(folder: string, name: string) {
  return folder === '' ? name : `${folder}/${name}`
}

export function parentOf(path: string) {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
}

export function baseName(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}
