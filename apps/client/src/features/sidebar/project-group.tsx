import { Add01Icon, ArrowDown01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useProjectName } from '@/api/projects'
import { ProjectIcon } from '@/components/icons'
import { MachineLogo } from '@/constants/machine-icons'
import { DesktopGroupedSessionItem } from '@/features/sidebar/desktop-grouped-session-item'
import { MobileGroupedSessionItem } from '@/features/sidebar/mobile-grouped-session-item'
import {
  chatKey,
  chatSelected,
  chatSelection,
  chatSessionId,
} from '@/lib/outbox'
import { openSession } from '@/lib/sessions'
import {
  activityOf,
  machineOf,
  type MachineSession,
  useStore,
} from '@/lib/store'
import { cn } from '@/lib/utils'

export function ProjectGroup(props: {
  machine: string
  projectId: string
  sessions: MachineSession[]
  ordered: MachineSession[]
  collapsed: boolean
  onToggle: () => void
  mobile: boolean
}) {
  const name = useProjectName(props.machine, props.projectId)
  const machineIcon = useStore((state) => machineOf(state, props.machine).icon)
  const selection = useStore((state) => state.selection)
  const machines = useStore((state) => state.machines)

  return (
    <>
      <li className="mx-0.5 mt-3 flex h-8 shrink-0 items-center gap-0.5 first:mt-0">
        <button
          aria-expanded={!props.collapsed}
          className="text-sidebar-foreground hover:bg-sidebar-row-hover flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1.5 text-left"
          onClick={props.onToggle}
        >
          <HugeiconsIcon
            icon={ArrowDown01Icon}
            className={cn(
              'text-sidebar-muted-foreground/70 size-4 shrink-0 transition-transform',
              props.collapsed && '-rotate-90'
            )}
          />
          <ProjectIcon
            machine={props.machine}
            projectId={props.projectId}
            className="size-4 shrink-0"
          />
          <span className="min-w-0 truncate text-sm font-medium">{name}</span>
          {machines.length > 1 && (
            <MachineLogo
              icon={machineIcon}
              className="text-sidebar-muted-foreground/60 size-3.5 shrink-0"
            />
          )}
          <span className="text-sidebar-muted-foreground/70 ml-auto shrink-0 text-xs tabular-nums">
            {props.sessions.length}
          </span>
        </button>
        <button
          className="text-sidebar-muted-foreground/80 hover:bg-sidebar-row-hover hover:text-sidebar-foreground flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[var(--control-radius)]"
          title="New thread"
          aria-label="New thread"
          onClick={() =>
            openSession({
              machine: props.machine,
              projectId: props.projectId,
              worktreeId: null,
              sessionId: null,
              pending: null,
            })
          }
        >
          <HugeiconsIcon
            icon={Add01Icon}
            className="size-4 text-(--sidebar-icon-color)"
          />
        </button>
      </li>
      {!props.collapsed && (
        <li className="list-none">
          <ul className="before:bg-sidebar-muted-foreground/30 *:after:border-sidebar-muted-foreground/30 relative flex flex-col gap-px *:relative *:pl-6 before:pointer-events-none before:absolute before:top-0 before:bottom-9 before:left-3.75 before:w-px *:after:pointer-events-none *:after:absolute *:after:top-0 *:after:left-3.75 *:after:h-1/2 *:after:w-2.25 *:after:rounded-bl-md *:after:border-b *:after:border-l">
            {props.sessions.map((session) => {
              const item = {
                session,
                selected: chatSelected(selection, session),
                activity: activityOf(machines, session.machine, session.id),
                unseen: session.unread,
                saved: chatSessionId(session.id) !== null,
                onSelect: () => openSession(chatSelection(session)),
              }
              const index = props.ordered.indexOf(session)
              return props.mobile ? (
                <MobileGroupedSessionItem key={chatKey(session)} {...item} />
              ) : (
                <DesktopGroupedSessionItem
                  key={chatKey(session)}
                  {...item}
                  hotkey={index >= 0 && index < 9 ? String(index + 1) : null}
                />
              )
            })}
          </ul>
        </li>
      )}
    </>
  )
}
