import {
  ArrowDown01Icon,
  Cancel01Icon,
  Copy01Icon,
  GitCommitIcon,
  GitCompareArrowsIcon,
  GitMergeIcon,
  GitPullRequestDraftIcon,
  Loading03Icon,
  MoreHorizontalIcon,
  ThumbsUpIcon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react'
import { BranchIcon } from '@offsite/core/icons/git'
import type {
  MergeMethod,
  PullRequestAction,
  PullRequestDetails,
} from '@offsite/core/pull-requests'
import { useState } from 'react'
import { useLocalStorage, useReadLocalStorage } from 'usehooks-ts'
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
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useCopy } from '@/lib/clipboard'
import { deactivateSession } from '@/lib/sessions'
import { untilGuardLeft } from '@/lib/url'
import { MergeStatus, type Notice } from './merge-status'

type Perform = (action: PullRequestAction, label: string) => Promise<boolean>

const methodLabels: Record<
  MergeMethod,
  { menu: string; merge: string; done: string; icon: IconSvgElement }
> = {
  squash: {
    menu: 'Squash and merge',
    merge: 'Squash Merge',
    done: 'Squash & Done',
    icon: GitCommitIcon,
  },
  merge: {
    menu: 'Create a merge commit',
    merge: 'Merge',
    done: 'Merge & Done',
    icon: GitMergeIcon,
  },
  rebase: {
    menu: 'Rebase and merge',
    merge: 'Rebase Merge',
    done: 'Rebase & Done',
    icon: GitCompareArrowsIcon,
  },
}

export function PullRequestActions(props: {
  machine: string
  sessionId: string | null
  url: string
  details: PullRequestDetails | null
  busy: PullRequestAction['kind'] | null
  notice: Notice | null
  onPerform: Perform
  onRun: (action: PullRequestAction) => Promise<boolean>
  onClose: () => void
}) {
  const details = props.details
  const [merging, setMerging] = useState(false)
  const [savedMethod, setSavedMethod] = useLocalStorage<MergeMethod>(
    `pullRequestMergeMethod:${props.url}`,
    'squash'
  )
  const [cleanup, setCleanup] = useLocalStorage('pullRequestDeleteBranch', true)
  const [markDone, setMarkDone] = useLocalStorage('pullRequestMarkDone', true)
  const finish = props.sessionId !== null && markDone
  const disabled = details === null || props.busy !== null
  const method =
    details === null || details.methods.includes(savedMethod)
      ? savedMethod
      : (details.methods[0] ?? null)
  const mergeable =
    details === null || (details.state === 'OPEN' && !details.draft)

  return (
    <div className="border-border/60 bg-background @container flex shrink-0 items-center gap-2 border-t px-3 py-2">
      <div className="min-w-0 flex-1">
        {details !== null && (
          <MergeStatus
            details={details}
            busy={props.busy}
            notice={props.notice}
          />
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              title="More actions"
              aria-label="More actions"
              disabled={disabled}
            >
              <HugeiconsIcon icon={MoreHorizontalIcon} className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {details !== null && (
              <MoreItems details={details} onPerform={props.onPerform} />
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {details !== null && details.state === 'OPEN' && details.draft && (
          <Button
            size="sm"
            disabled={disabled}
            onClick={() =>
              void props.onPerform({ kind: 'ready' }, 'Marked ready for review')
            }
          >
            {props.busy === 'ready' && (
              <HugeiconsIcon icon={Loading03Icon} className="animate-spin" />
            )}
            Ready for review
          </Button>
        )}
        {mergeable && method === null && (
          <Button
            size="sm"
            disabled
            title="This repository allows no merge method"
          >
            <HugeiconsIcon icon={GitMergeIcon} />
            Merge
          </Button>
        )}
        {mergeable && method !== null && (
          <div className="flex">
            <Button
              size="sm"
              className="rounded-r-none [&:active:not([aria-haspopup])]:scale-100"
              disabled={disabled}
              onClick={() => setMerging(true)}
            >
              {props.busy === 'merge' && (
                <HugeiconsIcon icon={Loading03Icon} className="animate-spin" />
              )}
              {props.busy !== 'merge' && (
                <MergeIcon method={method} done={finish} />
              )}
              {methodLabels[method][finish ? 'done' : 'merge']}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  className="relative rounded-l-none px-1.5 before:absolute before:inset-y-1.5 before:-left-px before:w-px before:bg-white/20"
                  disabled={disabled}
                  title="Choose how to merge"
                  aria-label="Choose how to merge"
                >
                  <HugeiconsIcon icon={ArrowDown01Icon} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {details !== null && (
                  <MethodItems
                    methods={details.methods}
                    method={method}
                    onMethod={setSavedMethod}
                    cleanup={details.crossRepository ? null : cleanup}
                    onCleanup={setCleanup}
                    markDone={props.sessionId === null ? null : markDone}
                    onMarkDone={setMarkDone}
                  />
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
        {details !== null && details.state === 'CLOSED' && (
          <Button
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() =>
              void props.onPerform({ kind: 'reopen' }, 'Pull request reopened')
            }
          >
            {props.busy === 'reopen' && (
              <HugeiconsIcon icon={Loading03Icon} className="animate-spin" />
            )}
            Reopen
          </Button>
        )}
      </div>
      <AlertDialog open={merging} onOpenChange={setMerging}>
        <AlertDialogContent focus="action">
          {details !== null && method !== null && (
            <MergeDialog
              details={details}
              method={method}
              cleanup={cleanup && !details.crossRepository}
              machine={props.machine}
              sessionId={finish ? props.sessionId : null}
              onConfirm={() =>
                props.onPerform(
                  {
                    kind: 'merge',
                    method,
                    deleteBranch: cleanup && !details.crossRepository,
                  },
                  `Merged #${details.number}`
                )
              }
              onMerge={() =>
                props.onRun({
                  kind: 'merge',
                  method,
                  deleteBranch: cleanup && !details.crossRepository,
                })
              }
              onClose={() => setMerging(false)}
              onDone={props.onClose}
            />
          )}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function MethodItems(props: {
  methods: MergeMethod[]
  method: MergeMethod
  onMethod: (method: MergeMethod) => void
  cleanup: boolean | null
  onCleanup: (cleanup: boolean) => void
  markDone: boolean | null
  onMarkDone: (markDone: boolean) => void
}) {
  return (
    <>
      <DropdownMenuRadioGroup
        value={props.method}
        onValueChange={(value) => {
          const method = props.methods.find((item) => item === value)
          if (method === undefined) {
            throw new Error(`unknown merge method ${value}`)
          }
          props.onMethod(method)
        }}
      >
        {props.methods.map((item) => (
          <DropdownMenuRadioItem key={item} value={item}>
            {methodLabels[item].menu}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      {(props.cleanup !== null || props.markDone !== null) && (
        <DropdownMenuSeparator />
      )}
      {props.cleanup !== null && (
        <DropdownMenuCheckboxItem
          checked={props.cleanup}
          onCheckedChange={props.onCleanup}
          onSelect={(event) => event.preventDefault()}
        >
          Delete branch after merge
        </DropdownMenuCheckboxItem>
      )}
      {props.markDone !== null && (
        <DropdownMenuCheckboxItem
          checked={props.markDone}
          onCheckedChange={props.onMarkDone}
          onSelect={(event) => event.preventDefault()}
        >
          Mark as done after merge
        </DropdownMenuCheckboxItem>
      )}
    </>
  )
}

function MoreItems(props: { details: PullRequestDetails; onPerform: Perform }) {
  const details = props.details
  const clipboard = useCopy()

  return (
    <>
      {details.state !== 'MERGED' &&
        details.local &&
        details.head !== details.current && (
          <DropdownMenuItem
            onSelect={() =>
              void props.onPerform(
                { kind: 'checkout' },
                `Checked out ${details.head}`
              )
            }
          >
            <HugeiconsIcon icon={BranchIcon} />
            Check out branch
          </DropdownMenuItem>
        )}
      {details.state === 'OPEN' && details.author !== details.viewer && (
        <DropdownMenuItem
          onSelect={() =>
            void props.onPerform({ kind: 'approve' }, 'Pull request approved')
          }
        >
          <HugeiconsIcon icon={ThumbsUpIcon} />
          Approve
        </DropdownMenuItem>
      )}
      {details.state === 'OPEN' && !details.draft && (
        <DropdownMenuItem
          onSelect={() =>
            void props.onPerform({ kind: 'draft' }, 'Converted to draft')
          }
        >
          <HugeiconsIcon icon={GitPullRequestDraftIcon} />
          Convert to draft
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={() => void clipboard.copy(details.url)}>
        <HugeiconsIcon icon={Copy01Icon} />
        Copy link
      </DropdownMenuItem>
      {details.state === 'OPEN' && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() =>
              void props.onPerform({ kind: 'close' }, 'Pull request closed')
            }
          >
            <HugeiconsIcon icon={Cancel01Icon} />
            Close pull request
          </DropdownMenuItem>
        </>
      )}
    </>
  )
}

function MergeDialog(props: {
  details: PullRequestDetails
  method: MergeMethod
  cleanup: boolean
  machine: string
  sessionId: string | null
  onConfirm: () => Promise<boolean>
  onMerge: () => Promise<boolean>
  onClose: () => void
  onDone: () => void
}) {
  const details = props.details
  const sessionId = props.sessionId
  const [finishing, setFinishing] = useState(false)
  const scope = useReadLocalStorage<{
    machine: string
    projectId: string
  } | null>('sidebarScope')

  const label =
    methodLabels[props.method][sessionId === null ? 'merge' : 'done']

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>
          {label} #{details.number}?
        </AlertDialogTitle>
        <AlertDialogDescription>
          Merges into <code>{details.base}</code>
          {props.cleanup &&
            (sessionId === null
              ? ' and deletes the branch'
              : ', deletes the branch')}
          {sessionId !== null && ' and marks this thread as done'}.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={finishing}>Cancel</AlertDialogCancel>
        {sessionId === null && (
          <AlertDialogAction onClick={() => void props.onConfirm()}>
            <MergeIcon method={props.method} done={false} />
            {label}
          </AlertDialogAction>
        )}
        {sessionId !== null && (
          <AlertDialogAction
            disabled={finishing}
            onClick={async (event) => {
              event.preventDefault()
              setFinishing(true)
              if (!(await props.onMerge())) {
                setFinishing(false)
                return
              }
              props.onClose()
              await untilGuardLeft()
              props.onDone()
              void deactivateSession(props.machine, sessionId, scope)
            }}
          >
            {finishing && (
              <HugeiconsIcon icon={Loading03Icon} className="animate-spin" />
            )}
            {!finishing && <MergeIcon method={props.method} done />}
            {label}
          </AlertDialogAction>
        )}
      </AlertDialogFooter>
    </>
  )
}

function MergeIcon(props: { method: MergeMethod; done: boolean }) {
  if (!props.done) {
    return <HugeiconsIcon icon={methodLabels[props.method].icon} />
  }
  return (
    <span className="relative inline-flex size-4 shrink-0 items-center justify-center">
      <HugeiconsIcon icon={methodLabels[props.method].icon} />
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden
        className="absolute top-[7.5px] left-[8px] size-[13px]"
      >
        <path
          d="M5 12.5l4.5 4.5L19 7"
          stroke="currentColor"
          strokeWidth={1.85}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}
