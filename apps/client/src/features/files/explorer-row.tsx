import {
  ChevronRightIcon,
  Folder01Icon,
  FolderClosedIcon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import type { DragEvent, MouseEvent } from 'react'
import { FileTypeIcon } from '@/components/file-icon'
import { baseName } from '@/features/files/explorer'
import type { Row } from '@/features/files/explorer-tree'
import { NameInput } from '@/features/files/name-input'
import { cn } from '@/lib/utils'

export function ExplorerRow(props: {
  row: Row
  open: boolean
  selected: boolean
  focused: boolean
  cut: boolean
  dropping: boolean
  draggable: boolean
  onClick: (event: MouseEvent) => void
  onDragStart: (event: DragEvent) => void
  onDragEnd: () => void
}) {
  const row = props.row
  return (
    <div
      role="treeitem"
      tabIndex={-1}
      aria-selected={props.selected}
      aria-expanded={row.folder ? props.open : undefined}
      aria-level={row.depth + 1}
      data-path={row.path}
      data-folder={row.folder}
      draggable={props.draggable}
      className={cn(
        'text-sidebar-foreground hover:bg-sidebar-row-hover relative flex h-[22px] w-full cursor-pointer items-center gap-1.5 pr-2 text-[13px] select-none',
        props.selected && 'bg-sidebar-row-active',
        props.focused &&
          'group-focus-within/tree:outline-ring group-focus-within/tree:outline group-focus-within/tree:-outline-offset-1',
        props.cut && 'opacity-50',
        props.dropping && 'bg-primary/15'
      )}
      style={{ paddingLeft: 8 + row.depth * 12 }}
      onClick={props.onClick}
      onDragStart={props.onDragStart}
      onDragEnd={props.onDragEnd}
    >
      {Array.from({ length: row.depth }, (_, level) => (
        <span
          key={level}
          aria-hidden
          className="border-sidebar-border pointer-events-none absolute inset-y-0 border-l opacity-0 transition-opacity group-hover/tree:opacity-100"
          style={{ left: 16 + level * 12 }}
        />
      ))}
      {row.folder && (
        <HugeiconsIcon
          icon={ChevronRightIcon}
          aria-hidden
          className={cn(
            'text-muted-foreground size-4 shrink-0 transition-transform',
            props.open && 'rotate-90'
          )}
        />
      )}
      {!row.folder && <span aria-hidden className="size-4 shrink-0" />}
      {row.folder && (
        <HugeiconsIcon
          icon={props.open ? Folder01Icon : FolderClosedIcon}
          className="text-muted-foreground size-4 shrink-0"
        />
      )}
      {!row.folder && <FileTypeIcon path={row.path} />}
      <span className="truncate">{baseName(row.path)}</span>
    </div>
  )
}

export function ExplorerInput(props: {
  depth: number
  folder: boolean
  initial: string
  onCommit: (value: string) => void
  onCancel: () => void
}) {
  return (
    <div
      className="flex h-[22px] items-center gap-1.5 pr-2"
      style={{ paddingLeft: 8 + props.depth * 12 }}
    >
      <span aria-hidden className="size-4 shrink-0" />
      {props.folder && (
        <HugeiconsIcon
          icon={FolderClosedIcon}
          className="text-muted-foreground size-4 shrink-0"
        />
      )}
      {!props.folder && <FileTypeIcon path={props.initial} />}
      <NameInput
        initial={props.initial}
        onCommit={props.onCommit}
        onCancel={props.onCancel}
      />
    </div>
  )
}
