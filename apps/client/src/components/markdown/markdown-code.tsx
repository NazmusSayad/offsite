import {
  CheckIcon,
  CopyIcon,
  SourceCodeIcon,
  TextWrapIcon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { lazy, memo, Suspense, useRef, useState } from 'react'
import { bundledLanguagesInfo } from 'shiki/langs'
import { Highlight } from '@/components/markdown/highlight'
import { LanguageIcon } from '@/components/markdown/language-icon'
import {
  DiagramContextMenu,
  type DiagramSubject,
  DiagramToolbar,
  DiagramViewerActions,
} from '@/components/markdown/media-menu'
import { Diagram, diagramSvg } from '@/components/markdown/mermaid'
import { SvgImage } from '@/components/markdown/svg-image'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { useCopy } from '@/lib/clipboard'

const FileViewer = lazy(async () => ({
  default: (await import('@/components/file-viewer')).FileViewer,
}))

export const CodeBlock = memo(CodeBlockView)

function CodeBlockView(props: {
  code: string
  language: string
  open: boolean
}) {
  const [wrap, setWrap] = useState(true)
  const [source, setSource] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const diagram = useRef<HTMLButtonElement>(null)
  const clipboard = useCopy()
  const language = languageInfo(props.language)
  const drawing =
    props.language === 'mermaid'
      ? 'mermaid'
      : props.language === 'svg'
        ? 'svg'
        : null
  const drawable =
    drawing !== null &&
    !props.open &&
    props.code.trim() !== '' &&
    failed !== props.code
  const drawLabel = drawing === 'svg' ? 'Show image' : 'Show diagram'
  const wrapLabel = wrap ? 'Disable line wrap' : 'Wrap lines'
  const copyLabel = clipboard.copied ? 'Copied' : 'Copy code'

  if (drawing !== null && drawable && !source) {
    return (
      <Drawing
        subject={{ kind: drawing, code: props.code, diagram }}
        onShowCode={() => setSource(true)}
        onError={setFailed}
      />
    )
  }

  return (
    <div
      className="chat-markdown-codeblock border-border/70 bg-secondary dark:bg-input/32 my-[0.65rem] overflow-hidden rounded-lg border leading-snug dark:border-transparent"
      data-language={props.language}
      data-wrap={wrap}
    >
      <div className="chat-markdown-codeblock-header flex items-center justify-between gap-2 pt-1.5 pr-1.5 pb-0 pl-3 select-none">
        <span className="text-2xs inline-flex min-w-0 items-center gap-2 font-mono">
          <LanguageIcon
            language={language?.id ?? props.language.toLowerCase()}
          />
          <span className="truncate">
            {props.language === 'mermaid'
              ? 'Mermaid Diagram'
              : props.language === 'svg'
                ? 'SVG Image'
                : (language?.name ?? props.language)}
          </span>
        </span>
        <span className="flex items-center gap-0.5" role="toolbar">
          {drawable && (
            <Tooltip label={drawLabel}>
              <Button
                type="button"
                variant="secondary"
                size="icon-micro"
                aria-pressed
                aria-label={drawLabel}
                onClick={() => setSource(false)}
              >
                <HugeiconsIcon icon={SourceCodeIcon} className="size-4" />
              </Button>
            </Tooltip>
          )}
          <Tooltip label={wrapLabel}>
            <Button
              type="button"
              variant={wrap ? 'secondary' : 'ghost-muted'}
              size="icon-micro"
              aria-pressed={wrap}
              aria-label={wrapLabel}
              onClick={() => setWrap(!wrap)}
            >
              <HugeiconsIcon icon={TextWrapIcon} className="size-4" />
            </Button>
          </Tooltip>
          <Tooltip label={copyLabel}>
            <Button
              type="button"
              variant="ghost-muted"
              size="icon-micro"
              aria-label={copyLabel}
              onClick={() => void clipboard.copy(props.code)}
            >
              <HugeiconsIcon
                icon={clipboard.copied ? CheckIcon : CopyIcon}
                className="size-4"
              />
            </Button>
          </Tooltip>
        </span>
      </div>
      <Highlight
        code={props.code}
        language={props.language === 'svg' ? 'xml' : props.language}
      />
    </div>
  )
}

function Drawing(props: {
  subject: DiagramSubject
  onShowCode: () => void
  onError: (code: string) => void
}) {
  const [fullscreen, setFullscreen] = useState(false)
  const subject = props.subject
  return (
    <div className="group/drawing relative my-[0.65rem]">
      <DiagramContextMenu subject={subject} onShowCode={props.onShowCode}>
        <button
          ref={subject.diagram}
          type="button"
          aria-label={subject.kind === 'svg' ? 'View image' : 'View diagram'}
          className="chat-markdown-mermaid focus-visible:ring-ring block w-full cursor-zoom-in overflow-x-auto rounded-lg outline-none focus-visible:ring-2"
          onClick={() => setFullscreen(true)}
        >
          {subject.kind === 'svg' ? (
            <SvgImage code={subject.code} onError={props.onError} />
          ) : (
            <Diagram code={subject.code} onError={props.onError} />
          )}
        </button>
      </DiagramContextMenu>
      <DiagramToolbar
        subject={subject}
        onShowCode={props.onShowCode}
        onFullscreen={() => setFullscreen(true)}
      />
      {fullscreen && (
        <Suspense>
          <FileViewer
            name={subject.kind === 'svg' ? 'SVG image' : 'Mermaid diagram'}
            load={async () => ({
              kind: 'image',
              src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(diagramSvg(subject.diagram.current))}`,
            })}
            actions={<DiagramViewerActions subject={subject} />}
            onClose={() => setFullscreen(false)}
          />
        </Suspense>
      )}
    </div>
  )
}

function languageInfo(language: string) {
  const normalized = language.toLowerCase()
  return bundledLanguagesInfo.find(
    (item) => item.id === normalized || item.aliases?.includes(normalized)
  )
}
