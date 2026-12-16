import type { Item } from '@offsite/core/items'
import type { RpcMethods } from '@offsite/core/protocol'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { call } from '@/api/connection'
import { errorMessage } from '@/lib/utils'

export function TaskView(props: {
  machine: string
  sessionId: string
  item: Extract<Item, { kind: 'command' }>
  path: string | null
  events: string[]
  running: boolean
}) {
  const [output, setOutput] = useState<
    RpcMethods['tasks.output']['result'] | undefined
  >(undefined)
  const [error, setError] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  useEffect(() => {
    const path = props.path
    if (path === null) {
      return
    }
    let current = true
    async function load(file: string) {
      try {
        const result = await call(props.machine, 'tasks.output', {
          sessionId: props.sessionId,
          path: file,
        })
        if (!current) {
          return
        }
        setOutput(result)
        setError(null)
      } catch (caught) {
        if (current) {
          setError(errorMessage(caught))
        }
      }
    }
    void load(path)
    const timer = props.running
      ? window.setInterval(() => void load(path), 2000)
      : null
    return () => {
      current = false
      if (timer !== null) {
        window.clearInterval(timer)
      }
    }
  }, [props.machine, props.sessionId, props.path, props.running])

  useLayoutEffect(() => {
    const element = scroller.current
    if (element !== null && pinned.current) {
      element.scrollTop = element.scrollHeight
    }
  }, [output, props.events, props.item.output])

  const shown =
    props.path === null
      ? props.events.join('\n') || props.item.output
      : (output?.text ?? '')

  return (
    <div
      ref={scroller}
      className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain p-3 wrap-anywhere"
      onScroll={(event) => {
        const element = event.currentTarget
        pinned.current =
          element.scrollHeight - element.scrollTop - element.clientHeight < 40
      }}
    >
      {props.item.command !== '' && (
        <p className="text-muted-foreground pb-2 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap">
          $ {props.item.command}
        </p>
      )}
      {props.item.exitCode != null && (
        <p className="text-muted-foreground pb-2 text-xs">
          Exit code {props.item.exitCode}
        </p>
      )}
      {error !== null && <p className="text-destructive text-xs">{error}</p>}
      {error === null && props.path !== null && output === undefined && (
        <p className="text-muted-foreground text-xs">Loading…</p>
      )}
      {error === null && props.path !== null && output === null && (
        <p className="text-muted-foreground text-xs">
          The output file no longer exists.
        </p>
      )}
      {output?.truncated === true && (
        <p className="text-muted-foreground pb-2 text-xs">
          Showing the end of the output.
        </p>
      )}
      {((props.path === null && shown === '') || output?.text === '') && (
        <p className="text-muted-foreground text-xs">
          {props.running ? 'No output yet.' : 'No output.'}
        </p>
      )}
      {shown !== '' && (
        <pre className="bg-secondary text-foreground rounded-lg p-3 font-mono text-xs leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap select-text">
          {shown}
        </pre>
      )}
    </div>
  )
}
