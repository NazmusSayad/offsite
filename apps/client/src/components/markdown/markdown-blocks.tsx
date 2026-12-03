import {
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  Download01Icon,
  FullScreenIcon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Children,
  type ReactNode,
  isValidElement,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import { FileTypeIcon } from '@/components/file-icon'
import { elementImage, imageFormats } from '@/components/markdown/export-image'
import { PreviewDialog, PreviewHeader } from '@/components/preview-dialog'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip } from '@/components/ui/tooltip'
import { useCopy } from '@/lib/clipboard'
import { saveBlob } from '@/lib/media'
import { showError } from '@/lib/store'
import { cn } from '@/lib/utils'

export function MarkdownTable(props: { children: ReactNode }) {
  const container = useRef<HTMLDivElement>(null)
  const edge = useRef<HTMLDivElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const table = useRef<HTMLTableElement>(null)
  const imageTable = useRef<HTMLTableElement>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const clipboard = useCopy()
  const copyLabel = clipboard.copied ? 'Copied' : 'Copy table'

  useLayoutEffect(() => {
    if (edge.current === null) {
      throw new Error('Table edge is not mounted')
    }
    labelCells(table.current)
    stackIfWide(container.current, scroll.current)
    const observer = new ResizeObserver(() =>
      stackIfWide(container.current, scroll.current)
    )
    observer.observe(edge.current)
    return () => observer.disconnect()
  })

  async function tableImage(type: string) {
    flushSync(() => setExporting(true))
    try {
      return await elementImage(imageTable.current, type)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div
      ref={container}
      className="chat-markdown-table-container group/table relative"
    >
      <div ref={edge} aria-hidden className="absolute inset-x-0 top-0 h-0" />
      <div ref={scroll} className="chat-markdown-table-scroll">
        <table ref={table}>{props.children}</table>
      </div>
      {exporting && (
        <div aria-hidden className="fixed top-0 left-[-100000px] w-max">
          <table ref={imageTable}>{props.children}</table>
        </div>
      )}
      <div className="mt-0.5 flex items-center justify-end gap-0.5 opacity-0 transition-opacity duration-200 select-none group-hover/table:opacity-100 focus-within:opacity-100 has-aria-expanded:opacity-100 pointer-coarse:opacity-100">
        <Tooltip label="Fullscreen">
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-micro"
            aria-label="Fullscreen"
            onClick={() => setFullscreen(true)}
          >
            <HugeiconsIcon icon={FullScreenIcon} className="size-4" />
          </Button>
        </Tooltip>
        <DropdownMenu>
          <Tooltip label="Download table">
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-micro"
                aria-label="Download table"
              >
                <HugeiconsIcon icon={Download01Icon} className="size-4" />
              </Button>
            </DropdownMenuTrigger>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-auto">
            <DropdownMenuItem
              onSelect={() =>
                saveBlob(
                  new Blob([tableText(table.current, 'markdown')], {
                    type: 'text/markdown;charset=utf-8',
                  }),
                  'table.md'
                )
              }
            >
              Download as Markdown
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() =>
                saveBlob(
                  new Blob([tableText(table.current, 'csv')], {
                    type: 'text/csv;charset=utf-8',
                  }),
                  'table.csv'
                )
              }
            >
              Download as CSV
            </DropdownMenuItem>
            {imageFormats.map((format) => (
              <DropdownMenuItem
                key={format.type}
                onSelect={() =>
                  void tableImage(format.type)
                    .then((blob) => saveBlob(blob, `table.${format.extension}`))
                    .catch(showError)
                }
              >
                Download as {format.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <Tooltip label={copyLabel}>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-micro"
                aria-label={copyLabel}
              >
                <HugeiconsIcon
                  icon={clipboard.copied ? CheckIcon : CopyIcon}
                  className="size-4"
                />
              </Button>
            </DropdownMenuTrigger>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-auto">
            <DropdownMenuItem
              onSelect={() =>
                void clipboard.copy(tableText(table.current, 'markdown'))
              }
            >
              Copy as Markdown
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() =>
                void clipboard.copy(tableText(table.current, 'csv'))
              }
            >
              Copy as CSV
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => void clipboard.copyImage(tableImage('image/png'))}
            >
              Copy as PNG
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <PreviewDialog open={fullscreen} onClose={() => setFullscreen(false)}>
        <PreviewHeader
          title="Table"
          icon={<FileTypeIcon path="Table" className="size-3.5" />}
        />
        <div className="chat-markdown min-h-0 flex-1 overflow-auto p-4 leading-relaxed">
          <table>{props.children}</table>
        </div>
      </PreviewDialog>
    </div>
  )
}

function labelCells(table: HTMLTableElement | null) {
  if (table === null) {
    throw new Error('Table is not mounted')
  }
  const headers = [...(table.tHead?.rows[0]?.cells ?? [])].map((cell) =>
    (cell.textContent ?? '').trim()
  )
  for (const body of table.tBodies) {
    for (const row of body.rows) {
      for (const [index, cell] of [...row.cells].entries()) {
        cell.dataset.label = headers[index] ?? ''
      }
    }
  }
}

function stackIfWide(
  container: HTMLDivElement | null,
  scroll: HTMLDivElement | null
) {
  if (container === null || scroll === null) {
    throw new Error('Table is not mounted')
  }
  delete container.dataset.stacked
  if (scroll.scrollWidth > scroll.clientWidth) {
    container.dataset.stacked = ''
  }
}

function tableText(
  element: HTMLTableElement | null,
  format: 'markdown' | 'csv'
) {
  if (element === null) {
    throw new Error('Nothing to export')
  }
  const rows = [...element.rows].map((row) =>
    [...row.cells].map((cell) => (cell.textContent ?? '').trim())
  )
  if (format === 'markdown') {
    return rows
      .flatMap((row, index) => {
        const line = `| ${row.map((cell) => cell.replaceAll('|', '\\|')).join(' | ')} |`
        return index === 0
          ? [line, `| ${row.map(() => '---').join(' | ')} |`]
          : [line]
      })
      .join('\n')
  }
  if (format === 'csv') {
    return rows
      .map((row) =>
        row
          .map((cell) =>
            /[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell
          )
          .join(',')
      )
      .join('\n')
  }
  throw new Error(`Unknown table format: ${format}`)
}

export function MarkdownDetails(props: { open: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(props.open)
  const nodes = Children.toArray(props.children)
  const index = nodes.findIndex(
    (child) => isValidElement(child) && child.type === 'summary'
  )
  const summary = nodes[index]
  return (
    <div className="border-border/60 my-2 border-y">
      <button
        type="button"
        aria-expanded={open}
        className="text-foreground flex w-full items-center gap-2 py-2 text-left text-sm font-medium"
        onClick={() => setOpen(!open)}
      >
        <HugeiconsIcon
          icon={ChevronRightIcon}
          aria-hidden
          className={cn(
            'text-muted-foreground size-4 shrink-0 transition-transform',
            open && 'rotate-90'
          )}
        />
        <span>
          {isValidElement<{ children?: ReactNode }>(summary) &&
          summary.props.children !== undefined
            ? summary.props.children
            : 'Details'}
        </span>
      </button>
      {open && (
        <div className="text-foreground/80 ps-6 pb-3">
          {nodes.filter((_, position) => position !== index)}
        </div>
      )}
    </div>
  )
}
