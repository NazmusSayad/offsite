import { PanelLeftIcon, ViewIcon, XIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import type { SourceControlRepo } from '@offsite/core/git'
import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import { call } from '@/api/connection'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { DocumentPane } from '@/features/files/document-pane'
import { editorKey } from '@/features/files/editor-keys'
import {
  type EditorSettings,
  loadEditorState,
  saveEditorState,
} from '@/features/files/editor-state'
import { EditorTabs } from '@/features/files/editor-tabs'
import { Explorer, parentOf } from '@/features/files/explorer'
import { isInside, withAncestors } from '@/features/files/explorer-tree'
import { monaco } from '@/features/files/monaco'
import { QuickOpenDialog } from '@/features/files/quick-open'
import { ConflictPrompt, SavePrompt } from '@/features/files/save-prompt'
import { SearchView } from '@/features/files/search-view'
import { StatusBar } from '@/features/files/status-bar'
import { useBlockStaging } from '@/features/files/use-block-staging'
import { useEditorHosts } from '@/features/files/use-editor-hosts'
import { useEditorModels } from '@/features/files/use-editor-models'
import { useTabs } from '@/features/files/use-tabs'
import { ViewSwitcher } from '@/features/files/view-switcher'
import { BranchDialog } from '@/features/git/branch-picker'
import {
  fileTab,
  previewTab,
  type TabSpec,
} from '@/features/source-control/changes'
import { DiffToolbar } from '@/features/source-control/diff-toolbar'
import { GitStatus } from '@/features/source-control/git-status'
import { SourceControlView } from '@/features/source-control/source-control-view'
import { useRepos } from '@/features/source-control/use-repos'
import { placePathOf, projectOf, showError, useStore } from '@/lib/store'
import { cn, drag } from '@/lib/utils'

export function EditorDialog(props: {
  machine: string
  projectId: string
  worktreeId: string | null
  sessionId: string | null
  onClose: () => void
}) {
  const project = useStore((state) =>
    projectOf(state, props.machine, props.projectId)
  )
  const root = useStore(
    (state) =>
      placePathOf(state, props.machine, props.projectId, props.worktreeId) ?? ''
  )
  const [saved] = useState(() => loadEditorState(props.machine, props))
  const [views] = useState(
    () => new Map(saved.tabs.map((tab) => [tab.spec.id, tab.view]))
  )
  const [settings, setSettings] = useState(() => ({
    ...saved.settings,
    width: Math.min(saved.settings.width, window.innerWidth * 0.6),
  }))
  const [expanded, setExpanded] = useState(saved.expanded)
  const [recent, setRecent] = useState(saved.recent)
  const [picking, setPicking] = useState(false)
  const [searchFocus, setSearchFocus] = useState(0)
  const [version, setVersion] = useState(0)
  const [busy, setBusy] = useState(0)
  const [checkout, setCheckout] = useState<SourceControlRepo | null>(null)
  const hosts = useEditorHosts()
  const editor = hosts.editor
  const diff = hosts.diff
  const refresh = useCallback(() => setVersion((count) => count + 1), [])
  const documents = useTabs({
    machine: props.machine,
    projectId: props.projectId,
    worktreeId: props.worktreeId,
    saved,
    onSaved: refresh,
    onClose: () => {
      persist()
      props.onClose()
    },
  })

  const active = documents.active

  function reloadActive() {
    if (active !== null) {
      void documents.reload(active)
    }
  }

  const status = useRepos({
    machine: props.machine,
    projectId: props.projectId,
    worktreeId: props.worktreeId,
    version,
    onLoaded: reloadActive,
  })
  const repos = status.repos
  const current = documents.tabs.find((tab) => tab.spec.id === active)
  const text =
    current?.document.status === 'text' && current.spec.preview !== true
      ? current.document
      : null
  const previewed =
    current?.document.status === 'text' && current.spec.preview === true
      ? current.document.modified
      : null
  const original = text?.original ?? null
  const modified = text?.modified ?? null
  const editable = current?.spec.right.kind === 'worktree'
  const repo =
    repos?.find((item) => item.path === current?.spec.repo) ??
    repos?.at(0) ??
    null
  const markdown =
    original === null && modified?.getLanguageId() === 'markdown'
      ? modified
      : null
  const activePath = current?.spec.path ?? null
  const [revealed, setRevealed] = useState(activePath)

  if (revealed !== activePath) {
    setRevealed(activePath)
    if (activePath !== null) {
      setExpanded((value) => withAncestors(value, parentOf(activePath)))
      setRecent((value) => [
        activePath,
        ...value.filter((path) => path !== activePath).slice(0, 49),
      ])
    }
  }

  const models = useEditorModels({
    editor,
    diff,
    original,
    modified,
    active,
    editable,
    views,
  })
  const shown = models.shown

  useEffect(() => documents.releaseModels())

  const refreshActive = useEffectEvent(reloadActive)

  useEffect(() => refreshActive(), [active])

  useBlockStaging({
    machine: props.machine,
    projectId: props.projectId,
    worktreeId: props.worktreeId,
    spec: current?.spec,
    original,
    modified,
    onPerform: perform,
  })

  function open(spec: TabSpec, focus = true) {
    if (window.innerWidth < 640) {
      change({ sidebar: false })
    }
    if (spec.id !== active) {
      models.focusNext(focus)
    }
    void documents.open(spec)
  }

  function openAt(path: string, range: monaco.IRange) {
    const spec = fileTab('', path)
    models.reveal(spec.id, range)
    open(spec)
  }

  function showSearch(update: Partial<EditorSettings['search']>) {
    change({
      view: 'search',
      sidebar: true,
      search: { ...settings.search, ...update },
    })
    setSearchFocus((value) => value + 1)
  }

  async function perform(task: () => Promise<unknown>) {
    setBusy((count) => count + 1)
    try {
      await task()
    } catch (caught) {
      showError(caught)
    } finally {
      setBusy((count) => count - 1)
      refresh()
    }
  }

  function change(update: Partial<EditorSettings>) {
    setSettings((value) => ({ ...value, ...update }))
  }

  function persist() {
    if (shown.current !== null) {
      views.set(shown.current.id, shown.current.editor.saveViewState())
    }
    saveEditorState(props.machine, props, {
      tabs: documents.tabs.map((tab) => ({
        spec: tab.spec,
        view: views.get(tab.spec.id) ?? null,
      })),
      active,
      expanded,
      recent,
      settings,
    })
  }

  useEffect(persist)

  const toggle = (
    <Button
      size="icon-micro"
      variant="ghost"
      title="Toggle Primary Side Bar"
      aria-label="Toggle Primary Side Bar"
      aria-pressed={settings.sidebar}
      onClick={() => change({ sidebar: !settings.sidebar })}
    >
      <HugeiconsIcon icon={PanelLeftIcon} className="size-4" />
    </Button>
  )

  const header = (
    <>
      {toggle}
      <ViewSwitcher view={settings.view} onView={(view) => change({ view })} />
    </>
  )

  return (
    <Dialog open onOpenChange={() => documents.requestClose()}>
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        className="top-0 left-0 flex h-dvh w-dvw max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:max-w-none"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          const key = editorKey(event)
          if (key === null || (key === 'preview' && markdown === null)) {
            return
          }
          event.preventDefault()
          event.stopPropagation()
          if (key === 'save' && active !== null) {
            void documents.save(active, false)
          }
          if (key === 'close' && active !== null) {
            documents.close(active)
          }
          if (key === 'open') {
            setPicking(true)
          }
          if (key === 'search') {
            const selected = models.selectedText()
            showSearch(
              selected === '' || selected.includes('\n')
                ? {}
                : { query: { ...settings.search.query, pattern: selected } }
            )
          }
          if (key === 'preview') {
            change({ preview: !settings.preview })
          }
        }}
      >
        <div className="flex min-h-0 flex-1">
          <div
            className={cn(
              'border-sidebar-border relative shrink-0 border-r',
              !settings.sidebar && 'hidden'
            )}
            style={{ width: settings.width }}
          >
            {settings.view === 'explorer' && (
              <Explorer
                machine={props.machine}
                projectId={props.projectId}
                worktreeId={props.worktreeId}
                root={root}
                header={header}
                expanded={expanded}
                onExpanded={setExpanded}
                active={current?.spec.path ?? null}
                onOpen={(path, focus) => open(fileTab('', path), focus)}
                onPreview={(path) => open(previewTab('', path))}
                onRenamed={(from, to) => {
                  models.focusNext(!isInside(activePath, from))
                  documents.renamed(from, to)
                }}
                onDeleted={(path) => {
                  models.focusNext(!isInside(activePath, path))
                  documents.deleted(path)
                }}
                onFindInFolder={(folder) =>
                  showSearch({
                    details: true,
                    query: { ...settings.search.query, include: folder },
                  })
                }
              />
            )}
            {settings.view === 'search' && (
              <SearchView
                machine={props.machine}
                projectId={props.projectId}
                worktreeId={props.worktreeId}
                header={header}
                settings={settings.search}
                onSettings={(update) =>
                  setSettings((value) => ({
                    ...value,
                    search: { ...value.search, ...update },
                  }))
                }
                focus={searchFocus}
                onOpen={openAt}
                onReplaced={refresh}
              />
            )}
            {settings.view === 'scm' && (
              <SourceControlView
                machine={props.machine}
                projectId={props.projectId}
                worktreeId={props.worktreeId}
                sessionId={props.sessionId}
                name={project?.name ?? ''}
                root={root}
                header={header}
                repos={repos}
                error={status.error}
                busy={busy > 0}
                settings={settings}
                onSettings={change}
                onMessage={(path, message) =>
                  setSettings((value) => ({
                    ...value,
                    messages: { ...value.messages, [path]: message },
                  }))
                }
                active={active}
                onOpen={open}
                onRefresh={refresh}
                onPerform={perform}
                onCheckout={setCheckout}
              />
            )}
            <div
              role="separator"
              aria-orientation="vertical"
              className="hover:bg-primary absolute inset-y-0 -right-0.5 z-10 w-1 cursor-col-resize touch-none transition-colors delay-100"
              onPointerDown={(event) =>
                drag(event, (move) =>
                  change({
                    width: Math.min(
                      Math.max(move.clientX, 200),
                      window.innerWidth - 240
                    ),
                  })
                )
              }
            />
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="bg-sidebar flex h-9 shrink-0 items-center shadow-[inset_0_-1px_0_var(--sidebar-border)]">
              {!settings.sidebar && (
                <div className="shrink-0 px-1.5">{toggle}</div>
              )}
              <DialogTitle className="sr-only">Editor</DialogTitle>
              <EditorTabs
                tabs={documents.tabs.map((tab) => ({
                  id: tab.spec.id,
                  path: tab.spec.path,
                  label: tab.spec.label,
                }))}
                active={active}
                dirty={documents.dirty.map((tab) => tab.spec.id)}
                onSelect={documents.setActive}
                onClose={documents.close}
              />
              {current !== undefined && original !== null && (
                <DiffToolbar
                  onOpenFile={() =>
                    open(fileTab(current.spec.repo, current.spec.path))
                  }
                  onPrevious={() => diff?.goToDiff('previous')}
                  onNext={() => diff?.goToDiff('next')}
                />
              )}
              {markdown !== null && (
                <Button
                  size="icon-micro"
                  variant="ghost"
                  className="ml-1.5 shrink-0"
                  title="Toggle Preview"
                  aria-label="Toggle Preview"
                  aria-pressed={settings.preview}
                  onClick={() => change({ preview: !settings.preview })}
                >
                  <HugeiconsIcon icon={ViewIcon} className="size-4" />
                </Button>
              )}
              <Button
                size="icon-micro"
                variant="ghost"
                className="mx-1.5 shrink-0"
                title="Close"
                aria-label="Close"
                onClick={documents.requestClose}
              >
                <HugeiconsIcon icon={XIcon} className="size-4" />
              </Button>
            </div>
            <DocumentPane
              machine={props.machine}
              projectId={props.projectId}
              worktreeId={props.worktreeId}
              hosts={hosts}
              tab={current}
              original={original}
              modified={modified}
              markdown={markdown}
              previewed={previewed}
              preview={settings.preview}
              view={settings.view}
              onOpen={(path) => open(fileTab('', path))}
            />
          </div>
        </div>
        <StatusBar
          editor={
            modified === null
              ? null
              : original === null
                ? editor
                : (diff?.getModifiedEditor() ?? null)
          }
          language={text?.language ?? null}
        >
          {repo !== null && (
            <GitStatus
              repo={repo}
              busy={busy > 0}
              onCheckout={() => setCheckout(repo)}
              onSync={() =>
                void perform(() =>
                  call(props.machine, 'git.sync', {
                    projectId: props.projectId,
                    worktreeId: props.worktreeId,
                    repo: repo.path,
                  })
                )
              }
              onPublish={() =>
                void perform(() =>
                  call(props.machine, 'git.push', {
                    projectId: props.projectId,
                    worktreeId: props.worktreeId,
                    repo: repo.path,
                  })
                )
              }
            />
          )}
        </StatusBar>
        <SavePrompt
          open={documents.closing !== null}
          tabs={documents.closingTabs}
          onCancel={() => documents.setClosing(null)}
          onFinish={(saving) => void documents.finish(saving)}
        />
        <ConflictPrompt {...documents.conflict} />
        <QuickOpenDialog
          open={picking}
          onOpenChange={setPicking}
          machine={props.machine}
          projectId={props.projectId}
          worktreeId={props.worktreeId}
          recent={recent.filter((path) => path !== activePath)}
          active={text === null ? null : activePath}
          onOpen={(path, range) => {
            setPicking(false)
            if (range === null) {
              open(fileTab('', path))
              return
            }
            openAt(path, range)
          }}
        />
        {checkout !== null && (
          <BranchDialog
            machine={props.machine}
            projectId={props.projectId}
            worktreeId={props.worktreeId}
            repo={{
              ...checkout,
              changed:
                checkout.merge.length +
                checkout.staged.length +
                checkout.changes.length,
            }}
            onRefresh={refresh}
            onClose={() => setCheckout(null)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
