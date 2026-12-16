import { useState } from 'react'
import { commandLabel } from './command-summary'
import type { ToolItem } from './tool-parts'
import { ToolRow } from './tool-row'
import { MessageCopyButton } from './user-message'

export function ShellTool(props: {
  item: Extract<ToolItem, { kind: 'command' }>
  pending: boolean
}) {
  const [open, setOpen] = useState(false)
  const { item } = props
  const { title, detail } = commandLabel(item)
  const state =
    item.status === 'failed'
      ? 'Failed'
      : item.status === 'stopped'
        ? 'Stopped'
        : ''
  return (
    <ToolRow
      title={[title, state].filter(Boolean).join(' · ')}
      subtitle={open ? undefined : detail}
      args={[
        ...(item.exitCode == null ? [] : [`exit ${item.exitCode}`]),
        ...(item.durationMs == null ? [] : [`${item.durationMs / 1000}s`]),
      ]}
      pending={props.pending}
      grouped
      open={open}
      onToggle={() => setOpen(!open)}
      rail={false}
    >
      <div
        dir="ltr"
        className="group/output border-border relative w-full overflow-hidden rounded-md border"
      >
        <div className="absolute top-1 right-1 opacity-0 transition-opacity group-hover/output:opacity-100 focus-within:opacity-100">
          <MessageCopyButton text={item.command} />
        </div>
        <div className="max-h-60 [scrollbar-width:none] overflow-x-hidden overflow-y-auto">
          <pre className="m-0 font-mono text-[13px] leading-5 tracking-[-0.04px] [overflow-wrap:anywhere] whitespace-pre-wrap select-text">
            <code>
              <span className="text-foreground block p-3">{item.command}</span>
              {item.output !== '' && (
                <span className="border-border bg-muted text-muted-foreground block border-t p-3">
                  {item.output}
                </span>
              )}
            </code>
          </pre>
        </div>
      </div>
    </ToolRow>
  )
}
