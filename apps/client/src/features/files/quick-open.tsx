import { byLengthAsc, Fzf, type FzfResultItem } from 'fzf'
import { useEffect, useMemo, useRef, useState } from 'react'
import { call } from '@/api/connection'
import { FileTypeIcon } from '@/components/file-icon'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import type { monaco } from '@/features/files/monaco'
import { cn, errorMessage } from '@/lib/utils'

const RESULT_LIMIT = 100

type QuickOpenProps = {
  machine: string
  projectId: string
  worktreeId: string | null
  recent: string[]
  active: string | null
  onOpen: (path: string, range: monaco.IRange | null) => void
}

export function QuickOpenDialog(
  props: QuickOpenProps & {
    open: boolean
    onOpenChange: (open: boolean) => void
  }
) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        className="top-2 flex translate-y-0 flex-col gap-0 overflow-hidden p-0 sm:top-12 sm:max-w-xl"
      >
        <QuickOpen {...props} />
      </DialogContent>
    </Dialog>
  )
}

function QuickOpen(props: QuickOpenProps) {
  const [files, setFiles] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const parsed = /^(.*?)(?::(\d+))?(?::(\d+))?$/.exec(query.trim())
  const name = parsed?.[1] ?? ''
  const line = parsed?.[2] === undefined ? null : Number(parsed[2])
  const column = parsed?.[3] === undefined ? null : Number(parsed[3])
  const finder = useMemo(
    () =>
      new Fzf(files ?? [], {
        limit: RESULT_LIMIT,
        casing: 'case-insensitive',
        tiebreakers: [
          (a, b) => fileNameMatches(b) - fileNameMatches(a),
          byLengthAsc,
        ],
      }),
    [files]
  )
  const results: { path: string; positions: Set<number> }[] =
    name === ''
      ? (line !== null && props.active !== null
          ? [props.active]
          : props.recent
        ).map((path) => ({ path, positions: new Set<number>() }))
      : finder
          .find(name)
          .map((entry) => ({ path: entry.item, positions: entry.positions }))
  const current = Math.min(selected, results.length - 1)

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const found = await call(props.machine, 'files.find', {
          projectId: props.projectId,
          worktreeId: props.worktreeId,
        })
        if (live) {
          setFiles(found)
        }
      } catch (caught) {
        if (live) {
          setError(errorMessage(caught))
        }
      }
    })()
    return () => {
      live = false
    }
  }, [props.machine, props.projectId, props.worktreeId])

  useEffect(() => {
    list.current
      ?.querySelector(`[data-index="${current}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [current])

  return (
    <>
      <DialogTitle className="sr-only">Go to File</DialogTitle>
      <div className="border-b p-1.5">
        <input
          aria-label="Search files by name"
          placeholder="Search files by name (append : to go to a line)"
          className="bg-muted/50 focus:ring-ring placeholder:text-muted-foreground h-8 w-full rounded-md px-2.5 text-sm outline-none focus:ring-1"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setSelected(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const step = event.key === 'ArrowDown' ? 1 : -1
              setSelected(
                (current + step + results.length) % Math.max(results.length, 1)
              )
            }
            if (event.key === 'Enter' && results[current] !== undefined) {
              event.preventDefault()
              props.onOpen(results[current].path, rangeOf(line, column))
            }
          }}
        />
      </div>
      <div
        ref={list}
        role="listbox"
        aria-label="Files"
        className="max-h-[min(24rem,calc(100dvh-8rem))] overflow-y-auto p-1"
      >
        {name === '' && line === null && results.length > 0 && (
          <p className="text-muted-foreground px-2 pt-1 pb-1.5 text-xs">
            Recently opened
          </p>
        )}
        {results.map((result, index) => {
          const start = result.path.lastIndexOf('/') + 1
          return (
            <div
              key={result.path}
              role="option"
              aria-selected={index === current}
              tabIndex={-1}
              data-index={index}
              className={cn(
                'flex h-7 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px]',
                index === current && 'bg-accent text-accent-foreground'
              )}
              onPointerMove={() => setSelected(index)}
              onClick={() => props.onOpen(result.path, rangeOf(line, column))}
            >
              <FileTypeIcon path={result.path} />
              <span className="shrink-0">
                {highlighted(result.path, start, result.path.length, result)}
              </span>
              {start > 0 && (
                <span className="text-muted-foreground min-w-0 truncate text-xs">
                  {highlighted(result.path, 0, start - 1, result)}
                </span>
              )}
            </div>
          )
        })}
        {error !== null && (
          <p className="text-destructive px-2 py-1.5 text-xs wrap-anywhere">
            {error}
          </p>
        )}
        {error === null && files === null && name !== '' && (
          <p className="text-muted-foreground px-2 py-1.5 text-xs">
            Loading files…
          </p>
        )}
        {files !== null && name !== '' && results.length === 0 && (
          <p className="text-muted-foreground px-2 py-1.5 text-xs">
            No matching results
          </p>
        )}
      </div>
    </>
  )
}

function rangeOf(line: number | null, column: number | null) {
  if (line === null) {
    return null
  }
  return {
    startLineNumber: line,
    startColumn: column ?? 1,
    endLineNumber: line,
    endColumn: column ?? 1,
  }
}

function highlighted(
  path: string,
  start: number,
  end: number,
  result: { positions: Set<number> }
) {
  return Array.from({ length: end - start }, (_, offset) => {
    const index = start + offset
    return result.positions.has(index) ? (
      <span key={index} className="text-primary font-semibold">
        {path[index]}
      </span>
    ) : (
      path[index]
    )
  })
}

function fileNameMatches(entry: FzfResultItem) {
  const start = entry.item.lastIndexOf('/') + 1
  return [...entry.positions].filter((position) => position >= start).length
}
