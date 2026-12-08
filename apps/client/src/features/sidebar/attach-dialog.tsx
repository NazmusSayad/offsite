import { Loading03Icon, SearchIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useState } from 'react'
import { toast } from 'sonner'
import { call } from '@/api/connection'
import { machineKey } from '@/api/machines'
import { homePath, rankProjects } from '@/api/projects'
import { ProjectIcon } from '@/components/icons'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { renameDraft } from '@/features/composer/drafts'
import { moveSideQuestPick, sideDraftKey } from '@/features/side-quests/ask'
import { openSession } from '@/lib/sessions'
import {
  getState,
  type MachineProject,
  type MachineSession,
  machineOf,
  showAttach,
  useStore,
} from '@/lib/store'
import { cn, errorMessage, wide } from '@/lib/utils'

export function AttachDialog() {
  const session = useStore((state) => state.attaching)
  const [attaching, setAttaching] = useState<string | null>(null)
  return (
    <Dialog
      open={session !== null}
      onOpenChange={(open) => {
        if (!open && attaching === null) {
          showAttach(null)
        }
      }}
    >
      <DialogContent
        className="flex max-h-[min(36rem,85dvh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
        showCloseButton={attaching === null}
        onOpenAutoFocus={(event) => {
          if (!wide.matches) {
            event.preventDefault()
          }
        }}
      >
        {session !== null && (
          <AttachContent
            session={session}
            attaching={attaching}
            onAttaching={setAttaching}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function AttachContent(props: {
  session: MachineSession
  attaching: string | null
  onAttaching: (projectId: string | null) => void
}) {
  const session = props.session
  const projects = useStore((state) => state.projects)
  const home = useStore(
    (state) => machineOf(state, session.machine).system?.homeDir
  )
  const [query, setQuery] = useState('')
  const attaching = props.attaching
  const [error, setError] = useState<string | null>(null)
  const search = query.trim().toLowerCase()
  const ranked = rankProjects(
    projects.filter(
      (project) =>
        project.machine === session.machine &&
        !project.hidden &&
        !project.scratch
    )
  )
  const shown = [...ranked.top, ...ranked.more].filter((project) =>
    project.name.toLowerCase().includes(search)
  )

  async function attach(project: MachineProject) {
    props.onAttaching(project.id)
    setError(null)
    try {
      const result = await call(session.machine, 'sessions.attach', {
        sessionId: session.id,
        projectId: project.id,
      })
      if (result.sessionId !== session.id) {
        moveChatState(session.machine, session.id, result.sessionId)
      }
      props.onAttaching(null)
      showAttach(null)
      toast.success(`Attached this chat to ${project.name}`)
      const selection = getState().selection
      if (
        selection?.machine === session.machine &&
        selection.sessionId === session.id
      ) {
        openSession(
          {
            machine: session.machine,
            projectId: project.id,
            worktreeId: null,
            sessionId: result.sessionId,
            pending: null,
          },
          null,
          true
        )
      }
    } catch (failure) {
      props.onAttaching(null)
      setError(errorMessage(failure))
    }
  }

  return (
    <>
      <DialogHeader className="gap-1 px-5 pt-4 pr-12">
        <DialogTitle className="text-base">Attach to project</DialogTitle>
        <DialogDescription className="truncate">
          {session.title}
        </DialogDescription>
      </DialogHeader>
      <div className="mx-5 mt-4 flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3">
        <HugeiconsIcon
          icon={SearchIcon}
          className="text-muted-foreground size-4 shrink-0"
        />
        <input
          value={query}
          disabled={attaching !== null}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && shown.length > 0) {
              event.preventDefault()
              void attach(shown[0])
            }
          }}
          placeholder="Search projects"
          aria-label="Search projects"
          className="placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-sm outline-none"
        />
      </div>
      <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {shown.length === 0 && (
          <p className="text-muted-foreground px-2 py-6 text-center">
            {search === '' ? 'No projects on this machine' : 'No matches'}
          </p>
        )}
        {shown.map((project) => (
          <button
            key={project.id}
            type="button"
            disabled={attaching !== null}
            onClick={() => void attach(project)}
            className={cn(
              'hover:bg-accent focus-visible:bg-accent flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-left outline-none disabled:cursor-default disabled:hover:bg-transparent',
              attaching !== null && attaching !== project.id && 'opacity-50'
            )}
          >
            <ProjectIcon
              machine={project.machine}
              projectId={project.id}
              className="size-6 shrink-0"
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">{project.name}</span>
              <span className="text-muted-foreground truncate text-xs">
                {home === undefined
                  ? project.path
                  : homePath(project.path, home)}
              </span>
            </span>
            {attaching === project.id && (
              <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 text-xs">
                <HugeiconsIcon
                  icon={Loading03Icon}
                  className="size-4 animate-spin"
                />
                Attaching
              </span>
            )}
          </button>
        ))}
      </div>
      {error !== null && (
        <p className="text-destructive border-t px-5 py-3 text-xs">{error}</p>
      )}
    </>
  )
}

// Claude Code and Codex attach the chat under a new ID, so what this browser
// keeps for the chat moves to it.
function moveChatState(machine: string, from: string, to: string) {
  renameDraft(machineKey(machine, from), machineKey(machine, to))
  renameDraft(sideDraftKey(machine, from), sideDraftKey(machine, to))
  moveSideQuestPick(machine, from, to)
}
