import { FullScreenIcon, UnavailableIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useEffect, useState } from 'react'
import { FileTypeIcon } from '@/components/file-icon'
import { Markdown } from '@/components/markdown/markdown'
import { MarkdownFile } from '@/components/markdown/markdown-media'
import {
  type MediaSubject,
  MediaViewerActions,
} from '@/components/markdown/media-menu'
import { PreviewDialog, PreviewHeader } from '@/components/preview-dialog'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { errorMessage } from '@/lib/utils'

export function MediaMarkdown(props: {
  src: string | null
  error: string | null
  alt: string
  name: string
  raw: string
}) {
  const [fullscreen, setFullscreen] = useState(false)
  const [loaded, setLoaded] = useState<
    { src: string; text: string } | { src: string; error: string } | null
  >(null)

  useEffect(() => {
    if (props.src === null) {
      return
    }
    let current = true
    async function load(src: string) {
      try {
        const response = await fetch(src)
        if (!response.ok) {
          throw new Error(await response.text())
        }
        const text = await response.text()
        if (current) {
          setLoaded({ src, text })
        }
      } catch (caught) {
        if (current) {
          setLoaded({ src, error: errorMessage(caught) })
        }
      }
    }
    void load(props.src)
    return () => {
      current = false
    }
  }, [props.src])

  const file = loaded !== null && loaded.src === props.src ? loaded : null
  const error =
    props.error ?? (file !== null && 'error' in file ? file.error : null)
  if (error !== null) {
    return <MarkdownUnavailable reason={error} raw={props.raw} />
  }
  const title =
    props.alt === ''
      ? props.name.slice(props.name.lastIndexOf('/') + 1)
      : props.alt
  const text =
    file !== null && 'text' in file ? withoutFrontmatter(file.text) : null
  const subject: MediaSubject | null =
    props.src === null
      ? null
      : { src: props.src, kind: 'markdown', address: props.name, local: true }
  return (
    <span className="border-border/60 my-2 flex max-h-[min(30rem,70dvh)] w-full flex-col overflow-hidden rounded-lg border [&+br]:hidden">
      <span className="border-border/60 flex h-10 shrink-0 items-center gap-2 border-b pr-1 pl-3">
        <FileTypeIcon path={props.name} className="size-3.5 shrink-0" />
        <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
          {title}
        </span>
        {subject !== null && (
          <span className="flex items-center gap-1">
            <MediaViewerActions subject={subject} />
            <Tooltip label="Fullscreen" side="bottom">
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-sm"
                aria-label="Fullscreen"
                disabled={text === null}
                onClick={() => setFullscreen(true)}
              >
                <HugeiconsIcon icon={FullScreenIcon} className="size-4" />
              </Button>
            </Tooltip>
          </span>
        )}
      </span>
      {text === null ? (
        <span className="bg-muted/60 block h-24 shrink-0" />
      ) : (
        <span className="block min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <MarkdownFile value={props.name}>
            <Markdown text={text} />
          </MarkdownFile>
        </span>
      )}
      {fullscreen && subject !== null && text !== null && (
        <PreviewDialog open onClose={() => setFullscreen(false)}>
          <PreviewHeader
            title={title}
            icon={<FileTypeIcon path={props.name} className="size-3.5" />}
          >
            <MediaViewerActions subject={subject} />
          </PreviewHeader>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-3xl px-6 py-8">
              <MarkdownFile value={props.name}>
                <Markdown text={text} />
              </MarkdownFile>
            </div>
          </div>
        </PreviewDialog>
      )}
    </span>
  )
}

function withoutFrontmatter(text: string) {
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---(\r?\n|$)/, '')
}

function MarkdownUnavailable(props: { reason: string; raw: string }) {
  return (
    <span className="border-border/70 text-muted-foreground my-2 flex w-fit max-w-full flex-col gap-1 rounded-lg border border-dashed px-3 py-2 text-xs [&+br]:hidden">
      <span className="flex items-start gap-1.5">
        <HugeiconsIcon
          icon={UnavailableIcon}
          aria-hidden
          className="mt-px size-3.5 shrink-0"
        />
        <span>
          <span className="text-foreground/80 font-medium">
            Markdown unavailable
          </span>
          {` · ${props.reason}`}
        </span>
      </span>
      <span className="text-2xs font-mono break-all opacity-80">
        {props.raw}
      </span>
    </span>
  )
}
