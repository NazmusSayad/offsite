import type { LegendListRef } from '@legendapp/list/react'
import { isEqual } from 'es-toolkit'
import { type RefObject, useEffect, useState } from 'react'
import type { Row, UserItem } from '@/features/transcript/timeline'
import { cn } from '@/lib/utils'

export type TurnJumperProps = {
  rows: Row[]
  list: RefObject<LegendListRef | null>
  scroller: RefObject<HTMLDivElement | null>
  onJump: (key: string) => void
}

type Turn = { key: string; index: number; item: UserItem }

export function useTurns(props: TurnJumperProps) {
  const [visible, setVisible] = useState<string[]>([])
  const turns = props.rows.flatMap((row, index) =>
    row.kind === 'user' ? [{ key: row.key, index, item: row.item }] : []
  )
  const current = Math.max(
    turns.findIndex((turn) => turn.key === visible[0]),
    0
  )

  useEffect(() => {
    const element = props.scroller.current
    if (element === null) {
      throw new Error('transcript is not mounted')
    }
    let frame = 0
    function update() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const state = props.list.current?.getState()
        if (state === undefined) {
          return
        }
        const next = turns.flatMap((turn, index) => {
          const last = (turns[index + 1]?.index ?? props.rows.length) - 1
          return turn.index <= state.end && last >= state.start
            ? [turn.key]
            : []
        })
        setVisible((previous) => (isEqual(previous, next) ? previous : next))
      })
    }
    const observer = new ResizeObserver(update)
    update()
    observer.observe(element)
    element.addEventListener('scroll', update, { passive: true })
    return () => {
      observer.disconnect()
      element.removeEventListener('scroll', update)
      cancelAnimationFrame(frame)
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [props.scroller, props.list, props.rows])

  return { turns, visible, current }
}

export function turnAt(
  rail: HTMLDivElement | null,
  pointer: number,
  count: number
) {
  if (rail === null) {
    throw new Error('message rail is not mounted')
  }
  const box = rail.getBoundingClientRect()
  const progress = Math.min(Math.max((pointer - box.top) / box.height, 0), 1)
  return Math.round(progress * (count - 1))
}

export function TurnMarkers(props: {
  turns: Turn[]
  visible: string[]
  hovered: number | null
  className: string
}) {
  return props.turns.map((turn, index) => {
    const distance =
      props.hovered === null ? null : Math.abs(index - props.hovered)
    const seen = props.visible.includes(turn.key)
    return (
      <span
        key={turn.key}
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute h-0.5 -translate-y-1/2 rounded-full transition-all duration-150 ease-out',
          props.className,
          distance === 0
            ? 'bg-foreground/85'
            : seen
              ? 'bg-foreground/55'
              : 'bg-foreground/20',
          distance === 0
            ? 'scale-x-100'
            : distance === 1
              ? 'scale-x-75'
              : distance === 2
                ? 'scale-x-[0.55]'
                : seen
                  ? 'scale-x-50'
                  : 'scale-x-[0.35]'
        )}
        style={{ top: place(index, props.turns.length) }}
      />
    )
  })
}

export function TurnPreview(props: {
  rows: Row[]
  turns: Turn[]
  hovered: number | null
  className: string
}) {
  if (props.hovered === null) {
    return null
  }
  const turn = props.turns[props.hovered]
  const reply = replyPreview(props.rows, turn.index)
  return (
    <div
      className={cn(
        'bg-popover text-popover-foreground animate-in fade-in-0 zoom-in-98 pointer-events-none absolute rounded-xl border p-3 shadow-lg/10 transition-[top,translate] duration-100 ease-out',
        props.className
      )}
      style={{
        top: place(props.hovered, props.turns.length),
        translate:
          props.hovered === 0
            ? '0 -0.75rem'
            : props.hovered === props.turns.length - 1
              ? '0 calc(-100% + 0.75rem)'
              : '0 -50%',
      }}
    >
      <p className="line-clamp-2 text-sm leading-5 font-medium wrap-anywhere">
        {promptPreview(turn.item)}
      </p>
      {reply !== '' && (
        <p className="text-muted-foreground mt-1 line-clamp-3 text-xs leading-[1.125rem] wrap-anywhere">
          {reply}
        </p>
      )}
    </div>
  )
}

export function promptPreview(item: UserItem) {
  const text = item.text.replace(/\s+/g, ' ').trim()
  if (text !== '') {
    return text.slice(0, 300)
  }
  return item.images.length > 0 ? 'Image' : 'Message'
}

function place(index: number, count: number) {
  return `${(index / (count - 1)) * 100}%`
}

function replyPreview(rows: Row[], index: number) {
  let reply = ''
  for (const row of rows.slice(index + 1)) {
    if (row.kind === 'user') {
      break
    }
    if (row.kind === 'assistant') {
      reply = row.text
    }
  }
  return reply
    .slice(0, 600)
    .replace(/[#*`>|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
