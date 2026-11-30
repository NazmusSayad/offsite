import { useEffect, useRef, useState } from 'react'
import {
  type TurnJumperProps,
  TurnMarkers,
  TurnPreview,
  turnAt,
  useTurns,
} from '@/features/transcript/turn-rail'

export function MobileTurnJumper(props: TurnJumperProps) {
  const [hovered, setHovered] = useState<number | null>(null)
  const [area, setArea] = useState({ top: 0, height: 0 })
  const rail = useRef<HTMLDivElement>(null)
  const tracked = useTurns(props)
  const turns = tracked.turns

  useEffect(() => {
    const element = props.scroller.current
    if (element === null) {
      throw new Error('transcript is not mounted')
    }
    const observer = new ResizeObserver(() =>
      setArea({ top: element.offsetTop, height: element.clientHeight })
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [props.scroller])

  if (turns.length < 2) {
    return null
  }

  return (
    <div
      ref={rail}
      aria-hidden="true"
      className="absolute left-0 z-20 w-6 -translate-y-1/2 select-none"
      style={{
        top: area.top + area.height / 2,
        height: Math.min((turns.length - 1) * 10, area.height * 0.6),
      }}
    >
      <div
        className="absolute inset-x-0 -inset-y-3 touch-none"
        onPointerDown={(event) =>
          setHovered(turnAt(rail.current, event.clientY, turns.length))
        }
        onPointerMove={(event) => {
          if (hovered !== null) {
            setHovered(turnAt(rail.current, event.clientY, turns.length))
          }
        }}
        onPointerUp={(event) => {
          if (hovered === null) {
            return
          }
          props.onJump(
            turns[turnAt(rail.current, event.clientY, turns.length)].key
          )
          setHovered(null)
        }}
        onPointerCancel={() => setHovered(null)}
      />
      <TurnMarkers
        turns={turns}
        visible={tracked.visible}
        hovered={hovered}
        className="left-0.5 w-2.5 origin-left"
      />
      <TurnPreview
        rows={props.rows}
        turns={turns}
        hovered={hovered}
        className="left-7 w-[min(20rem,calc(100vw-2.5rem))]"
      />
    </div>
  )
}
