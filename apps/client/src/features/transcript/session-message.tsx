import { BubbleChatIncomeIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { Markdown } from '@/components/markdown/markdown'
import type { SessionItem } from '@/features/transcript/timeline'

export function SessionMessage(props: { item: SessionItem }) {
  return (
    <div className="mx-auto w-full max-w-(--chat-content-max-width)">
      <div className="text-muted-foreground flex items-center gap-3 py-1 text-xs select-none">
        <span className="bg-border/70 h-px flex-1" />
        <span className="flex min-w-0 items-center gap-1.5">
          <HugeiconsIcon
            icon={BubbleChatIncomeIcon}
            className="size-3 shrink-0"
          />
          <span className="text-foreground min-w-0 truncate font-medium">
            {props.item.sender}
          </span>
          <span className="shrink-0">from another session</span>
        </span>
        <span className="bg-border/70 h-px flex-1" />
      </div>
      <div className="bg-muted/40 mt-2 rounded-lg border px-4 py-3 text-sm">
        <Markdown
          text={props.item.text}
          className="text-foreground"
          lineBreaks
          rawHtml={false}
        />
      </div>
    </div>
  )
}
