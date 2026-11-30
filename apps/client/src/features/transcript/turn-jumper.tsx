import { useSyncExternalStore } from 'react'
import { DesktopTurnJumper } from '@/features/transcript/desktop-turn-jumper'
import { MobileTurnJumper } from '@/features/transcript/mobile-turn-jumper'
import type { TurnJumperProps } from '@/features/transcript/turn-rail'
import { subscribeWide, wide } from '@/lib/utils'

export function TurnJumper(props: TurnJumperProps) {
  const desktop = useSyncExternalStore(subscribeWide, () => wide.matches)
  return desktop ? (
    <DesktopTurnJumper {...props} />
  ) : (
    <MobileTurnJumper {...props} />
  )
}
