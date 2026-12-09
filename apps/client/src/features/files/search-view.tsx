import {
  ChevronRightIcon,
  ChevronsDownUpIcon,
  Delete02Icon,
  FilterIcon,
  MoreHorizontalIcon,
  RefreshCwIcon,
  ReplaceAllIcon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import type { TextQuery } from '@offsite/core/file-search'
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'
import { call } from '@/api/connection'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import type { SearchSettings } from '@/features/files/editor-state'
import type { monaco } from '@/features/files/monaco'
import { SearchResults, type TextFile } from '@/features/files/search-results'
import { showError } from '@/lib/store'
import { cn, errorMessage } from '@/lib/utils'

const SEARCH_DELAY = 300

export function SearchView(props: {
  machine: string
  projectId: string
  worktreeId: string | null
  header: ReactNode
  settings: SearchSettings
  onSettings: (update: Partial<SearchSettings>) => void
  focus: number
  onOpen: (path: string, range: monaco.IRange) => void
  onReplaced: () => void
}) {
  const settings = props.settings
  const query = settings.query
  const [results, setResults] = useState<{
    query: TextQuery
    files: TextFile[]
    limited: boolean
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [searching, setSearching] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [collapsed, setCollapsed] = useState(new Set<string>())
  const [confirming, setConfirming] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const key = JSON.stringify(query)
  const files = query.pattern === '' || results === null ? [] : results.files
  const count = files.reduce((sum, file) => sum + file.matches.length, 0)

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [props.focus])

  useEffect(() => {
    const current: TextQuery = JSON.parse(key)
    if (current.pattern === '') {
      return
    }
    let live = true
    const timer = window.setTimeout(async () => {
      setSearching(true)
      try {
        const found = await call(props.machine, 'files.search', {
          projectId: props.projectId,
          worktreeId: props.worktreeId,
          query: current,
        })
        if (live) {
          setResults({ ...found, query: current })
          setError(null)
          setCollapsed(new Set())
        }
      } catch (caught) {
        if (live) {
          setResults(null)
          setError(errorMessage(caught))
        }
      } finally {
        if (live) {
          setSearching(false)
        }
      }
    }, SEARCH_DELAY)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [props.machine, props.projectId, props.worktreeId, key, refresh])

  function setQuery(update: Partial<TextQuery>) {
    props.onSettings({ query: { ...query, ...update } })
  }

  async function replace(searched: TextQuery, targets: TextFile[]) {
    try {
      await call(props.machine, 'files.replace', {
        projectId: props.projectId,
        worktreeId: props.worktreeId,
        query: searched,
        replacement: settings.replace,
        targets: targets.map((file) => ({
          path: file.path,
          matches: file.matches.map((match) => ({
            line: match.line,
            column: match.column,
          })),
        })),
      })
    } catch (caught) {
      showError(caught)
    }
    setRefresh((value) => value + 1)
    props.onReplaced()
  }

  return (
    <div className="bg-sidebar text-sidebar-foreground flex h-full min-h-0 flex-col">
      <div className="border-sidebar-border flex h-9 shrink-0 items-center gap-0.5 border-b px-1.5">
        {props.header}
        <Button
          size="icon-micro"
          variant="ghost"
          title="Refresh"
          aria-label="Refresh"
          disabled={query.pattern === ''}
          onClick={() => setRefresh((value) => value + 1)}
        >
          <HugeiconsIcon icon={RefreshCwIcon} className="size-4" />
        </Button>
        <Button
          size="icon-micro"
          variant="ghost"
          title="Clear Search Results"
          aria-label="Clear Search Results"
          disabled={query.pattern === ''}
          onClick={() => {
            setQuery({ pattern: '' })
            input.current?.focus()
          }}
        >
          <HugeiconsIcon icon={Delete02Icon} className="size-4" />
        </Button>
        <Button
          size="icon-micro"
          variant="ghost"
          title="Collapse All"
          aria-label="Collapse All"
          disabled={files.length === 0}
          onClick={() => setCollapsed(new Set(files.map((file) => file.path)))}
        >
          <HugeiconsIcon icon={ChevronsDownUpIcon} className="size-4" />
        </Button>
      </div>
      <div className="flex shrink-0 flex-col gap-1 py-2 pr-2 pl-0.5">
        <div className="flex gap-0.5">
          <button
            type="button"
            title="Toggle Replace"
            aria-label="Toggle Replace"
            aria-expanded={settings.replacing}
            className="hover:bg-sidebar-row-hover flex w-4 shrink-0 cursor-pointer items-center justify-center rounded-sm"
            onClick={() => props.onSettings({ replacing: !settings.replacing })}
          >
            <HugeiconsIcon
              icon={ChevronRightIcon}
              className={cn(
                'size-3.5 transition-transform',
                settings.replacing && 'rotate-90'
              )}
            />
          </button>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Field
              label="Search"
              placeholder="Search"
              value={query.pattern}
              inputRef={input}
              onChange={(pattern) => setQuery({ pattern })}
            >
              <Toggle
                title="Match Case"
                on={query.matchCase}
                onToggle={() => setQuery({ matchCase: !query.matchCase })}
              >
                Aa
              </Toggle>
              <Toggle
                title="Match Whole Word"
                on={query.wholeWord}
                onToggle={() => setQuery({ wholeWord: !query.wholeWord })}
              >
                <span className="underline underline-offset-2">ab</span>
              </Toggle>
              <Toggle
                title="Use Regular Expression"
                on={query.regex}
                onToggle={() => setQuery({ regex: !query.regex })}
              >
                .*
              </Toggle>
            </Field>
            {settings.replacing && (
              <div className="flex items-center gap-0.5">
                <Field
                  label="Replace"
                  placeholder="Replace"
                  value={settings.replace}
                  onChange={(replace) => props.onSettings({ replace })}
                />
                <Button
                  size="icon-micro"
                  variant="ghost"
                  title="Replace All"
                  aria-label="Replace All"
                  disabled={count === 0}
                  onClick={() => setConfirming(true)}
                >
                  <HugeiconsIcon icon={ReplaceAllIcon} className="size-4" />
                </Button>
              </div>
            )}
          </div>
        </div>
        <div className="flex justify-end">
          <Button
            size="icon-micro"
            variant="ghost"
            title="Toggle Search Details"
            aria-label="Toggle Search Details"
            aria-expanded={settings.details}
            onClick={() => props.onSettings({ details: !settings.details })}
          >
            <HugeiconsIcon icon={MoreHorizontalIcon} className="size-4" />
          </Button>
        </div>
        {settings.details && (
          <div className="flex flex-col gap-1 pl-4.5">
            <span className="text-muted-foreground text-xs">
              files to include
            </span>
            <Field
              label="files to include"
              placeholder="e.g. *.ts, src/**/include"
              value={query.include}
              onChange={(include) => setQuery({ include })}
            />
            <span className="text-muted-foreground text-xs">
              files to exclude
            </span>
            <Field
              label="files to exclude"
              placeholder="e.g. *.ts, src/**/exclude"
              value={query.exclude}
              onChange={(exclude) => setQuery({ exclude })}
            >
              <Toggle
                title="Use Ignore Files"
                on={query.ignoreFiles}
                onToggle={() => setQuery({ ignoreFiles: !query.ignoreFiles })}
              >
                <HugeiconsIcon icon={FilterIcon} className="size-3.5" />
              </Toggle>
            </Field>
          </div>
        )}
      </div>
      {query.pattern !== '' && (
        <p
          aria-live="polite"
          className="text-muted-foreground shrink-0 px-4 pb-1.5 text-xs wrap-anywhere"
        >
          {error ??
            (searching && results === null
              ? 'Searching…'
              : count === 0
                ? 'No results found'
                : `${count} ${count === 1 ? 'result' : 'results'} in ${files.length} ${files.length === 1 ? 'file' : 'files'}`)}
          {error === null && results?.limited === true && (
            <span className="block">
              Only the first results are shown. Narrow the search to see all.
            </span>
          )}
        </p>
      )}
      {results !== null && (
        <SearchResults
          files={files}
          query={results.query}
          replace={settings.replacing ? settings.replace : null}
          collapsed={collapsed}
          onCollapsed={setCollapsed}
          onOpen={(path, match) =>
            props.onOpen(path, {
              startLineNumber: match.line,
              startColumn: match.column + 1,
              endLineNumber: match.line,
              endColumn: match.column + 1 + match.length,
            })
          }
          onDismiss={(path, match) =>
            setResults({
              ...results,
              files: results.files
                .map((file) =>
                  file.path === path
                    ? {
                        ...file,
                        matches:
                          match === null
                            ? []
                            : file.matches.filter((item) => item !== match),
                      }
                    : file
                )
                .filter((file) => file.matches.length > 0),
            })
          }
          onReplace={(file) => void replace(results.query, [file])}
        />
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <ReplaceAllPrompt
            count={count}
            files={files.length}
            replace={settings.replace}
            onConfirm={() => {
              if (results !== null) {
                void replace(results.query, files)
              }
            }}
          />
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function ReplaceAllPrompt(props: {
  count: number
  files: number
  replace: string
  onConfirm: () => void
}) {
  const occurrences = `${props.count} ${props.count === 1 ? 'occurrence' : 'occurrences'} across ${props.files} ${props.files === 1 ? 'file' : 'files'}`
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>Replace All</AlertDialogTitle>
        <AlertDialogDescription>
          {props.replace === ''
            ? `Replace ${occurrences} with nothing?`
            : `Replace ${occurrences} with '${props.replace}'?`}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction icon={ReplaceAllIcon} onClick={props.onConfirm}>
          Replace
        </AlertDialogAction>
      </AlertDialogFooter>
    </>
  )
}

function Field(props: {
  label: string
  placeholder: string
  value: string
  inputRef?: RefObject<HTMLInputElement | null>
  onChange: (value: string) => void
  children?: ReactNode
}) {
  return (
    <div className="border-input bg-background focus-within:border-ring flex h-6.5 min-w-0 flex-1 items-center rounded-sm border pr-0.5">
      <input
        ref={props.inputRef}
        aria-label={props.label}
        placeholder={props.placeholder}
        spellCheck={false}
        className="placeholder:text-muted-foreground h-full min-w-0 flex-1 bg-transparent px-1.5 text-[13px] outline-none"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
      {props.children}
    </div>
  )
}

function Toggle(props: {
  title: string
  on: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      title={props.title}
      aria-label={props.title}
      aria-pressed={props.on}
      className={cn(
        'text-muted-foreground hover:bg-sidebar-row-hover flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-transparent font-mono text-[11px]',
        props.on && 'border-primary bg-primary/15 text-foreground'
      )}
      onClick={props.onToggle}
    >
      {props.children}
    </button>
  )
}
