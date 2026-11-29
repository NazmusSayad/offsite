import { FullScreenIcon, UnavailableIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { lazy, Suspense, useState } from 'react'
import { FileTypeIcon } from '@/components/file-icon'
import {
  type MediaSubject,
  MediaViewerActions,
} from '@/components/markdown/media-menu'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'

const PdfViewer = lazy(async () => ({
  default: (await import('@/components/pdf-viewer')).PdfViewer,
}))

const FileViewer = lazy(async () => ({
  default: (await import('@/components/file-viewer')).FileViewer,
}))

export function MediaPdf(props: {
  src: string | null
  error: string | null
  alt: string
  name: string
  raw: string
}) {
  const [fullscreen, setFullscreen] = useState(false)
  if (props.error !== null) {
    return <PdfUnavailable reason={props.error} raw={props.raw} />
  }
  const title =
    props.alt === ''
      ? props.name.slice(props.name.lastIndexOf('/') + 1)
      : props.alt
  const src = props.src
  const subject: MediaSubject | null =
    src === null ? null : { src, kind: 'pdf', address: props.name, local: true }
  return (
    <span className="border-border/60 my-2 flex h-[min(30rem,70dvh)] w-full flex-col overflow-hidden rounded-lg border [&+br]:hidden">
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
                onClick={() => setFullscreen(true)}
              >
                <HugeiconsIcon icon={FullScreenIcon} className="size-4" />
              </Button>
            </Tooltip>
          </span>
        )}
      </span>
      {src === null ? (
        <span className="bg-muted/60 block min-h-0 flex-1" />
      ) : (
        <span className="block min-h-0 flex-1">
          <Suspense>
            <PdfViewer src={src} />
          </Suspense>
        </span>
      )}
      {fullscreen && subject !== null && (
        <Suspense>
          <FileViewer
            name={title}
            load={async () => ({ kind: 'pdf', src: subject.src })}
            actions={<MediaViewerActions subject={subject} />}
            onClose={() => setFullscreen(false)}
          />
        </Suspense>
      )}
    </span>
  )
}

function PdfUnavailable(props: { reason: string; raw: string }) {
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
            PDF unavailable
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
