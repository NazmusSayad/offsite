import { useRef, useState } from 'react'
import {
  promptPreview,
  type TurnJumperProps,
  TurnMarkers,
  TurnPreview,
  turnAt,
  useTurns,
} from '@/features/transcript/turn-rail'

export function DesktopTurnJumper(props: TurnJumperProps) {
  const [hovered, setHovered] = useState<number | null>(null)
  const rail = useRef<HTMLDivElement>(null)
  const tracked = useTurns(props)
  const turns = tracked.turns

  if (turns.length < 2) {
    return null
  }

  return (
    <div
      ref={rail}
      className="absolute top-1/2 right-[calc(var(--app-scrollbar-width)+0.25rem)] z-20 w-8 -translate-y-1/2 select-none"
      style={{ height: `min(${(turns.length - 1) * 10}px, 60%)` }}
    >
      <button
        type="button"
        aria-label={`Jump to your message: ${promptPreview(turns[hovered ?? tracked.current].item)}`}
        className="focus-visible:ring-ring absolute inset-x-0 -inset-y-3 cursor-pointer rounded-md outline-none focus-visible:ring-2"
        onPointerMove={(event) =>
          setHovered(turnAt(rail.current, event.clientY, turns.length))
        }
        onPointerLeave={() => setHovered(null)}
        onFocus={() => setHovered((index) => index ?? tracked.current)}
        onBlur={() => setHovered(null)}
        onWheel={(event) => {
          if (props.scroller.current === null) {
            throw new Error('transcript is not mounted')
          }
          props.scroller.current.scrollBy({ top: event.deltaY })
        }}
        onClick={(event) => {
          const index =
            event.detail === 0
              ? hovered
              : turnAt(rail.current, event.clientY, turns.length)
          if (index === null) {
            throw new Error('no message is selected')
          }
          props.onJump(turns[index].key)
        }}
        onKeyDown={(event) => {
          const index = hovered ?? tracked.current
          const next =
            event.key === 'ArrowUp'
              ? index - 1
              : event.key === 'ArrowDown'
                ? index + 1
                : event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? turns.length - 1
                    : null
          if (next === null) {
            return
          }
          event.preventDefault()
          setHovered(Math.min(Math.max(next, 0), turns.length - 1))
        }}
      />
      <TurnMarkers
        turns={turns}
        visible={tracked.visible}
        hovered={hovered}
        className="right-1 w-5 origin-right"
      />
      <TurnPreview
        rows={props.rows}
        turns={turns}
        hovered={hovered}
        className="right-9 w-80"
      />
    </div>
  )
}
