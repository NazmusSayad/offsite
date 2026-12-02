import { CollapseIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'

export function WorkingRow(props: { compacting: boolean; sending: boolean }) {
  return (
    <div className="text-muted-foreground flex h-9 pt-3 text-[13px] leading-5 font-medium tracking-[-0.04px]">
      <span className="shimmer flex items-start gap-1">
        {props.compacting && (
          <HugeiconsIcon icon={CollapseIcon} className="my-0.75 size-3.5" />
        )}
        <span>
          {props.compacting
            ? 'Compacting'
            : props.sending
              ? 'Sending'
              : 'Working'}
          <span className="ellipsis">
            <span>.</span>
            <span>.</span>
            <span>.</span>
          </span>
        </span>
      </span>
    </div>
  )
}
