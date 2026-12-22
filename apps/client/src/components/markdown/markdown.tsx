import { GlobeIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { isMarkdownPath } from '@offsite/core/media'
import {
  type ComponentProps,
  createContext,
  memo,
  useContext,
  useState,
} from 'react'
import { VscGithubInverted } from 'react-icons/vsc'
import ReactMarkdown, {
  type Components,
  defaultUrlTransform,
  type ExtraProps,
} from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import {
  MarkdownBlockquote,
  remarkGithubAlerts,
} from '@/components/markdown/markdown-alerts'
import {
  MarkdownDetails,
  MarkdownTable,
} from '@/components/markdown/markdown-blocks'
import { CodeBlock } from '@/components/markdown/markdown-code'
import {
  rehypeStandaloneImages,
  rehypeTaskText,
  remarkUnclosedHtml,
} from '@/components/markdown/markdown-html'
import {
  GithubMedia,
  LocalMedia,
  RemoteMedia,
} from '@/components/markdown/markdown-media'
import { remarkWindowsPaths } from '@/components/markdown/markdown-paths'
import {
  remarkImages,
  remarkMentions,
  remarkSkills,
  remarkUploads,
} from '@/components/markdown/markdown-skills'
import { streamingParser } from '@/components/markdown/markdown-stream'
import { MediaInlineImage } from '@/components/markdown/media-image'
import { isGithubAttachment, mediaKind } from '@/lib/media'
import { openBrowser, isPullRequestUrl, openPullRequest } from '@/lib/url'
import { cn } from '@/lib/utils'

const schema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    blockquote: [...(defaultSchema.attributes?.blockquote ?? []), 'dataAlert'],
  },
  protocols: {
    ...defaultSchema.protocols,
    href: [...(defaultSchema.protocols?.href ?? []), 'file'],
  },
}

const failedHosts = new Set<string>()

const MarkdownSource = createContext({ text: '', streaming: false })

const components: Components = {
  blockquote({ node, children }) {
    return (
      <MarkdownBlockquote kind={node?.properties.dataAlert}>
        {children}
      </MarkdownBlockquote>
    )
  },
  ol({ node, start, children }) {
    const count =
      node?.children.filter(
        (child) => child.type === 'element' && child.tagName === 'li'
      ).length ?? 0
    const first = start ?? 1
    const width = Math.max(
      String(first).length,
      String(first + Math.max(count - 1, 0)).length
    )
    return (
      <ol
        start={start}
        ref={(element) => {
          if (element !== null && width > 1) {
            element.style.setProperty('--list-gutter', `${width + 2}ch`)
          }
        }}
      >
        {children}
      </ol>
    )
  },
  a({ node, href, children }) {
    const file = localFile(href)
    if (file !== null) {
      return (
        <a
          href={href}
          onClick={(event) => {
            event.preventDefault()
            openBrowser(file)
          }}
        >
          {children}
        </a>
      )
    }
    const host = externalHost(href)
    if (host === null) {
      return <a href={href}>{children}</a>
    }
    const plain = node?.children.every((child) => child.type === 'text')
      ? node.children
          .map((child) => (child.type === 'text' ? child.value : ''))
          .join('')
      : ''
    if (
      href !== undefined &&
      isGithubAttachment(href) &&
      plain === href &&
      node?.properties.dataStandalone === true
    ) {
      return (
        <GithubMedia
          url={href}
          alt=""
          raw={href}
          kind="video"
          size={undefined}
        />
      )
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => {
          if (href !== undefined && isPullRequestUrl(href)) {
            event.preventDefault()
            openPullRequest(href)
          }
        }}
      >
        {plain === '' ? (
          children
        ) : (
          <ExternalLinkText host={host} text={plain} />
        )}
      </a>
    )
  },
  table({ children }) {
    return <MarkdownTable>{children}</MarkdownTable>
  },
  details({ open, children }) {
    return <MarkdownDetails open={open === true}>{children}</MarkdownDetails>
  },
  p({ node, children }) {
    // Drops the image margin at the message edges so it adds no extra space there
    const first = node?.children.at(0)
    const last = node?.children.at(-1)
    const Paragraph = node?.children.some(
      (child) =>
        child.type === 'element' &&
        child.tagName === 'img' &&
        typeof child.properties.src === 'string' &&
        isMarkdownPath(child.properties.src)
    )
      ? 'div'
      : 'p'
    return (
      <Paragraph
        className={cn(
          Paragraph === 'div' && 'my-[0.65rem]',
          first?.type === 'element' &&
            first.tagName === 'img' &&
            'first:[&>:first-child]:mt-0',
          last?.type === 'element' &&
            last.tagName === 'img' &&
            'last:[&>:last-child]:mb-0'
        )}
      >
        {children}
      </Paragraph>
    )
  },
  img({ node, src, alt, width, height }) {
    if (typeof src !== 'string') {
      return null
    }
    if (
      (src.startsWith('/') && !src.startsWith('//')) ||
      src.startsWith('./')
    ) {
      return (
        <LocalMedia
          path={decodeURI(src).replace(/^\/(?=[a-z]:\/)/i, '')}
          alt={alt ?? ''}
          raw={`![${alt ?? ''}](${src})`}
        />
      )
    }
    const size = imageSize(Number(width), Number(height))
    if (isGithubAttachment(src)) {
      return (
        <GithubMedia
          url={src}
          alt={alt ?? ''}
          raw={`![${alt ?? ''}](${src})`}
          kind="image"
          size={size}
        />
      )
    }
    if (
      mediaKind(src) !== 'video' &&
      mediaKind(src) !== 'audio' &&
      (size !== undefined || node?.properties.dataStandalone !== true)
    ) {
      return <MediaInlineImage src={src} alt={alt ?? ''} style={size} />
    }
    return (
      <RemoteMedia src={src} alt={alt ?? ''} raw={`![${alt ?? ''}](${src})`} />
    )
  },
  pre: MarkdownPre,
}

function MarkdownPre(props: ComponentProps<'pre'> & ExtraProps) {
  const source = useContext(MarkdownSource)
  const node = props.node
  const code = node?.children[0]
  if (code?.type !== 'element' || code.tagName !== 'code') {
    return <pre>{props.children}</pre>
  }
  const text = code.children
    .map((child) => (child.type === 'text' ? child.value : ''))
    .join('')
  const classes = code.properties.className
  const language = Array.isArray(classes)
    ? classes
        .map(String)
        .find((name) => name.startsWith('language-'))
        ?.slice('language-'.length)
    : undefined
  return (
    <CodeBlock
      code={text.replace(/\n$/, '')}
      language={language === 'gitignore' ? 'ini' : (language ?? 'text')}
      open={source.streaming && !closedFence(source.text, node?.position, text)}
    />
  )
}

function closedFence(
  text: string,
  position:
    | { start: { offset?: number }; end: { offset?: number } }
    | undefined,
  code: string
) {
  const start = position?.start.offset
  const end = position?.end.offset
  if (start === undefined || end === undefined) {
    return false
  }
  const fence = text.slice(start, end)
  const opening = /^(?:`{3,}|~{3,})/.exec(fence)?.[0]
  const closing = /(?:^|\n)[ \t>]*(`{3,}|~{3,})[ \t\r]*$/.exec(fence)?.[1]
  return (
    opening !== undefined &&
    closing !== undefined &&
    opening[0] === closing[0] &&
    closing.length >= opening.length &&
    fence.replace(/\r$/, '').split(/\r\n|\r|\n/).length >
      code.split(/\r\n|\r|\n/).length
  )
}

export const Markdown = memo(MarkdownView)

function MarkdownView(props: {
  text: string
  className?: string
  streaming?: boolean
  lineBreaks?: boolean
  rawHtml?: boolean
  components?: Components
  skills?: string[]
  images?: boolean
  uploads?: boolean
  mentions?: boolean
}) {
  const [parser] = useState(streamingParser)
  return (
    <div
      className={cn(
        'chat-markdown text-foreground w-full min-w-0 text-sm leading-relaxed [overflow-wrap:anywhere] [word-break:break-word]',
        props.className
      )}
      data-streaming={props.streaming === true ? '' : undefined}
    >
      <MarkdownSource
        value={{ text: props.text, streaming: props.streaming === true }}
      >
        <ReactMarkdown
          remarkPlugins={[
            remarkGfm,
            remarkGithubAlerts,
            remarkWindowsPaths,
            ...(props.lineBreaks === true ? [remarkBreaks] : []),
            ...(props.streaming === true ? [parser] : []),
            ...(props.skills === undefined || props.skills.length === 0
              ? []
              : [remarkSkills(props.skills)]),
            ...(props.images === true ? [remarkImages()] : []),
            ...(props.uploads === true ? [remarkUploads()] : []),
            ...(props.mentions === true ? [remarkMentions()] : []),
            ...(props.rawHtml === false ? [] : [remarkUnclosedHtml]),
          ]}
          rehypePlugins={
            props.rawHtml === false
              ? [rehypeStandaloneImages, rehypeTaskText]
              : [
                  rehypeRaw,
                  [rehypeSanitize, schema],
                  rehypeStandaloneImages,
                  rehypeTaskText,
                ]
          }
          components={{ ...components, ...props.components }}
          urlTransform={(url) =>
            url.startsWith('file:') ? url : defaultUrlTransform(url)
          }
        >
          {props.text}
        </ReactMarkdown>
      </MarkdownSource>
    </div>
  )
}

function localFile(href: string | undefined) {
  if (
    href === undefined ||
    href === '' ||
    href.startsWith('#') ||
    href.startsWith('//')
  ) {
    return null
  }
  if (href.startsWith('file:')) {
    return href
  }
  if (!/^[a-z]:[\\/]/i.test(href) && /^[a-z][a-z0-9+.-]*:/i.test(href)) {
    return null
  }
  try {
    return decodeURI(href)
  } catch {
    return href
  }
}

function externalHost(href: string | undefined) {
  if (href === undefined || !/^https?:\/\//i.test(href)) {
    return null
  }
  try {
    return new URL(href).host
  } catch {
    return null
  }
}

const ExternalLinkText = memo(ExternalLinkTextView)

function ExternalLinkTextView(props: { host: string; text: string }) {
  const leading =
    /^https?:\/\//i.exec(props.text)?.[0].length ??
    Math.min(props.text.length, 1)
  return (
    <>
      <span className="whitespace-nowrap">
        <LinkFavicon host={props.host} />
        {props.text.slice(0, leading)}
      </span>
      {Array.from(props.text.slice(leading), (character, index) => (
        <span key={index}>
          {character}
          <wbr />
        </span>
      ))}
    </>
  )
}

function LinkFavicon(props: { host: string }) {
  const [failed, setFailed] = useState(failedHosts.has(props.host))
  const hostname = props.host.toLowerCase()
  const github = hostname === 'github.com' || hostname.endsWith('.github.com')

  return (
    <span
      className="ms-[0.25em] me-[0.2em] inline-flex size-[14px] [vertical-align:-0.125em]"
      aria-hidden
    >
      {github ? (
        <VscGithubInverted className="block size-full shrink-0 select-none" />
      ) : failed ? (
        <HugeiconsIcon
          icon={GlobeIcon}
          className="block size-full shrink-0 select-none"
        />
      ) : (
        <img
          src={`https://${props.host}/favicon.ico`}
          alt=""
          loading="lazy"
          draggable={false}
          className="block size-full shrink-0 rounded-sm select-none"
          onError={() => {
            failedHosts.add(props.host)
            setFailed(true)
          }}
        />
      )}
    </span>
  )
}

function imageSize(width: number, height: number) {
  const hasWidth = Number.isFinite(width) && width > 0
  const hasHeight = Number.isFinite(height) && height > 0
  if (hasWidth && hasHeight) {
    return { width, height: 'auto', aspectRatio: `${width} / ${height}` }
  }
  if (hasWidth) {
    return { width, height: 'auto' }
  }
  if (hasHeight) {
    return { height }
  }
  return undefined
}
