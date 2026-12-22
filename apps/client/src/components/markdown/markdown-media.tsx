import { isHtmlPath, isMarkdownPath, isPdfPath } from '@offsite/core/media'
import {
  createContext,
  type CSSProperties,
  useContext,
  useEffect,
  useState,
} from 'react'
import { MediaAudio } from '@/components/markdown/media-audio'
import { MediaHtml } from '@/components/markdown/media-html'
import { MediaImage, MediaSizedImage } from '@/components/markdown/media-image'
import { MediaMarkdown } from '@/components/markdown/media-markdown'
import { MediaPdf } from '@/components/markdown/media-pdf'
import { MediaVideo } from '@/components/markdown/media-video'
import {
  cachedMediaLink,
  cacheMediaLink,
  githubMediaUrl,
  type MediaLink,
  mediaFolder,
  mediaKind,
  mediaLink,
} from '@/lib/media'
import { type Place, useStore } from '@/lib/store'
import { errorMessage } from '@/lib/utils'

export const GithubRepository = createContext<string | null>(null)
export const MediaMessage = createContext<{
  id: string | null
  reply: boolean
}>({ id: null, reply: false })
export const MarkdownFile = createContext<string | null>(null)

export function LocalMedia(props: { path: string; alt: string; raw: string }) {
  const selection = useStore((state) => state.selection)
  const message = useContext(MediaMessage)
  const id = message.id
  const file = useContext(MarkdownFile)
  const path =
    file === null || /^(\/|[a-z]:\/)/i.test(props.path)
      ? props.path
      : `${file.slice(0, file.lastIndexOf('/') + 1)}${props.path.replace(/^\.\//, '')}`
  const kind =
    message.reply && isHtmlPath(path)
      ? 'html'
      : isPdfPath(path)
        ? 'pdf'
        : isMarkdownPath(path)
          ? 'markdown'
          : (mediaKind(path) ?? 'image')
  const [media, setMedia] = useState<
    { path: string; link: MediaLink } | { path: string; error: string } | null
  >(() => {
    const cached =
      selection === null || id === null
        ? null
        : cachedMediaLink(selection, id, path)
    return cached === null ? null : { path, link: cached }
  })
  const loaded = media !== null && media.path === path ? media : null
  const link = loaded !== null && 'link' in loaded ? loaded.link : null
  const folderLink =
    selection !== null && link?.folder === mediaFolder(selection) ? link : null

  useEffect(() => {
    if (selection === null || folderLink !== null) {
      return
    }
    let current = true
    async function load(place: Place, path: string) {
      try {
        const next = await mediaLink(place, path)
        if (current) {
          setMedia({ path, link: next })
        }
      } catch (caught) {
        if (current) {
          setMedia({ path, error: errorMessage(caught) })
        }
      }
    }
    void load(selection, path)
    return () => {
      current = false
    }
  }, [selection, path, folderLink])

  useEffect(() => {
    if (selection !== null && id !== null && folderLink !== null) {
      cacheMediaLink(selection, id, path, folderLink)
    }
  }, [selection, id, path, folderLink])

  const shown = {
    src: link?.src ?? null,
    error: loaded !== null && 'error' in loaded ? loaded.error : null,
    alt: props.alt,
    name: path,
    raw: props.raw,
  }
  switch (kind) {
    case 'html':
      return <MediaHtml {...shown} />
    case 'pdf':
      return <MediaPdf {...shown} />
    case 'markdown':
      return (
        <MediaMarkdown
          {...shown}
          error={
            file === null
              ? shown.error
              : 'Markdown files inside Markdown files are not shown'
          }
        />
      )
    case 'image':
      return (
        <MediaImage {...shown} size={link?.size ?? null} address={path} local />
      )
    case 'video':
      return (
        <MediaVideo {...shown} size={link?.size ?? null} address={path} local />
      )
    case 'audio':
      return <MediaAudio {...shown} address={path} local />
  }
}

export function GithubMedia(props: {
  url: string
  alt: string
  raw: string
  kind: 'image' | 'video'
  size: CSSProperties | undefined
}) {
  const machine = useStore((state) => state.selection?.machine ?? null)
  const projectId = useStore((state) => state.selection?.projectId ?? null)
  const worktreeId = useStore((state) => state.selection?.worktreeId ?? null)
  const repository = useContext(GithubRepository)
  const [media, setMedia] = useState<
    { url: string; src: string } | { url: string; error: string } | null
  >(null)

  useEffect(() => {
    if (machine === null || projectId === null) {
      return
    }
    let current = true
    async function load(place: Place, url: string) {
      try {
        const src = await githubMediaUrl(place, url, repository)
        if (current) {
          setMedia({ url, src })
        }
      } catch (caught) {
        if (current) {
          setMedia({ url, error: errorMessage(caught) })
        }
      }
    }
    void load({ machine, projectId, worktreeId }, props.url)
    return () => {
      current = false
    }
  }, [machine, projectId, worktreeId, repository, props.url])

  const loaded = media !== null && media.url === props.url ? media : null
  const shown = {
    src: loaded !== null && 'src' in loaded ? loaded.src : null,
    error: loaded !== null && 'error' in loaded ? loaded.error : null,
    alt: props.alt,
    raw: props.raw,
  }
  switch (props.kind) {
    case 'image':
      return props.size === undefined ? (
        <MediaImage
          {...shown}
          name="Image"
          size={null}
          address={props.url}
          local={false}
        />
      ) : (
        <MediaSizedImage {...shown} style={props.size} />
      )
    case 'video':
      return (
        <MediaVideo
          {...shown}
          name="Video"
          size={null}
          address={props.url}
          local={false}
        />
      )
  }
}

export function RemoteMedia(props: { src: string; alt: string; raw: string }) {
  const embedded = props.src.startsWith('data:')
  const shown = {
    src: props.src,
    error: null,
    alt: props.alt,
    name: embedded ? 'Image' : props.src.split(/[?#]/)[0],
    raw: props.raw,
    address: embedded ? null : props.src,
    local: false,
  }
  const kind = mediaKind(props.src) ?? 'image'
  switch (kind) {
    case 'image':
      return <MediaImage {...shown} size={null} />
    case 'video':
      return <MediaVideo {...shown} size={null} />
    case 'audio':
      return <MediaAudio {...shown} />
  }
}
