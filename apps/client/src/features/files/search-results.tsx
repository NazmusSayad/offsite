import {
  ChevronRightIcon,
  ReplaceIcon,
  XIcon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  replaceMatch,
  type TextMatch,
  type TextQuery,
} from '@offsite/core/file-search'
import type { Dispatch, SetStateAction } from 'react'
import { FileTypeIcon } from '@/components/file-icon'
import { Button } from '@/components/ui/button'
import { baseName, parentOf } from '@/features/files/explorer'
import { cn } from '@/lib/utils'

export type TextFile = { path: string; matches: TextMatch[] }

function matchKey(path: string, match: TextMatch) {
  return `${path}:${match.line}:${match.column}`
}

export function SearchResults(props: {
  files: TextFile[]
  query: TextQuery
  replace: string | null
  collapsed: Set<string>
  onCollapsed: Dispatch<SetStateAction<Set<string>>>
  onOpen: (path: string, match: TextMatch) => void
  onDismiss: (path: string, match: TextMatch | null) => void
  onReplace: (file: TextFile) => void
}) {
  return (
    <div role="tree" className="min-h-0 flex-1 overflow-y-auto pb-6">
      {props.files.map((file) => {
        const open = !props.collapsed.has(file.path)
        return (
          <div
            key={file.path}
            role="treeitem"
            aria-expanded={open}
            className="[contain-intrinsic-size:auto_44px] [content-visibility:auto]"
          >
            <div
              className="group/row hover:bg-sidebar-row-hover relative flex h-[22px] cursor-pointer items-center gap-1.5 pr-2 pl-2 text-[13px] select-none"
              title={file.path}
              onClick={() =>
                props.onCollapsed((current) => {
                  const next = new Set(current)
                  if (open) {
                    next.add(file.path)
                  }
                  if (!open) {
                    next.delete(file.path)
                  }
                  return next
                })
              }
            >
              <HugeiconsIcon
                icon={ChevronRightIcon}
                aria-hidden
                className={cn(
                  'text-muted-foreground size-4 shrink-0 transition-transform',
                  open && 'rotate-90'
                )}
              />
              <FileTypeIcon path={file.path} />
              <span className="shrink-0 truncate">{baseName(file.path)}</span>
              <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
                {parentOf(file.path)}
              </span>
              <span className="hidden shrink-0 items-center gap-0.5 group-hover/row:flex">
                {props.replace !== null && (
                  <RowAction
                    title="Replace All"
                    icon={ReplaceIcon}
                    onClick={() => props.onReplace(file)}
                  />
                )}
                <RowAction
                  title="Dismiss"
                  icon={XIcon}
                  onClick={() => props.onDismiss(file.path, null)}
                />
              </span>
              <span className="bg-muted text-foreground grid h-4.5 min-w-4.5 shrink-0 place-items-center rounded-full px-1 text-[11px] tabular-nums group-hover/row:hidden">
                {file.matches.length}
              </span>
            </div>
            {open && (
              <div role="group">
                {file.matches.map((match) => (
                  <div
                    key={matchKey(file.path, match)}
                    role="treeitem"
                    tabIndex={-1}
                    title={`${match.before}${match.text}${match.after}`}
                    className="group/row hover:bg-sidebar-row-hover flex h-[22px] cursor-pointer items-center gap-1 pr-2 pl-9 text-[13px] select-none"
                    onClick={() => props.onOpen(file.path, match)}
                  >
                    <span className="min-w-0 flex-1 truncate whitespace-pre">
                      {match.before}
                      {props.replace === null && (
                        <span className="bg-warning/30 rounded-[2px]">
                          {match.text}
                        </span>
                      )}
                      {props.replace !== null && (
                        <>
                          <span className="bg-destructive/25 rounded-[2px] line-through">
                            {match.text}
                          </span>
                          <span className="bg-success/25 rounded-[2px]">
                            {replaceMatch(
                              props.query,
                              match.text,
                              props.replace
                            )}
                          </span>
                        </>
                      )}
                      {match.after}
                    </span>
                    <span className="hidden shrink-0 items-center gap-0.5 group-hover/row:flex">
                      {props.replace !== null && (
                        <RowAction
                          title="Replace"
                          icon={ReplaceIcon}
                          onClick={() =>
                            props.onReplace({
                              path: file.path,
                              matches: [match],
                            })
                          }
                        />
                      )}
                      <RowAction
                        title="Dismiss"
                        icon={XIcon}
                        onClick={() => props.onDismiss(file.path, match)}
                      />
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function RowAction(props: {
  title: string
  icon: typeof XIcon
  onClick: () => void
}) {
  return (
    <Button
      size="icon-micro"
      variant="ghost"
      title={props.title}
      aria-label={props.title}
      onClick={(event) => {
        event.stopPropagation()
        props.onClick()
      }}
    >
      <HugeiconsIcon icon={props.icon} className="size-3.5" />
    </Button>
  )
}
