import { ArrowDown01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { EditorSettings } from '@/features/files/editor-state'

const viewNames: Record<EditorSettings['view'], string> = {
  explorer: 'Explorer',
  search: 'Search',
  scm: 'Source Control',
}

export function ViewSwitcher(props: {
  view: EditorSettings['view']
  onView: (view: EditorSettings['view']) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="hover:bg-accent data-[state=open]:bg-accent mr-auto ml-1 flex h-6 min-w-0 cursor-pointer items-center gap-1 rounded-sm px-1 text-[11px] font-bold tracking-wide uppercase outline-none">
        <span className="truncate">{viewNames[props.view]}</span>
        <HugeiconsIcon icon={ArrowDown01Icon} className="size-3.5 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="bg-popover! w-44">
        <DropdownMenuRadioGroup
          value={props.view}
          onValueChange={(value) => {
            if (value === 'explorer' || value === 'scm' || value === 'search') {
              props.onView(value)
            }
          }}
        >
          <DropdownMenuRadioItem value="explorer">
            Explorer
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="search">Search</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="scm">
            Source Control
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
