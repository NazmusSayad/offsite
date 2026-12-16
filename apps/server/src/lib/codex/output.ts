import { isRecord } from '../claude/content.ts'
import type { ThreadItem } from './types.ts'

export function contentText(content: unknown[]) {
  return content
    .map((block) => {
      if (isRecord(block)) {
        if (typeof block.text === 'string') {
          return block.text
        }
        switch (block.type) {
          case 'image':
          case 'inputImage':
          case 'input_image':
            return '[Image]'
          case 'audio':
          case 'inputAudio':
          case 'input_audio':
            return '[Audio]'
          case 'encrypted_content':
            return '[Encrypted content]'
        }
      }
      return typeof block === 'string' ? block : JSON.stringify(block, null, 2)
    })
    .join('\n')
}

function webUrl(value: unknown) {
  return typeof value === 'string' &&
    /^https?:\/\//i.test(value) &&
    URL.canParse(value)
    ? value
    : null
}

export function webDetails(item: Extract<ThreadItem, { type: 'webSearch' }>) {
  const action = item.action
  const links = new Map<string, string>()
  for (const result of item.results ?? []) {
    if (!isRecord(result)) {
      continue
    }
    const url = webUrl(result.url)
    if (url !== null) {
      links.set(url, typeof result.title === 'string' ? result.title : '')
    }
  }
  let query = item.query
  if (action?.type === 'search') {
    query = action.queries?.length
      ? action.queries.join(', ')
      : (action.query ?? query)
  } else if (action?.type === 'openPage' && webUrl(action.url)) {
    query = ''
  } else if (action?.type === 'findInPage') {
    query = action.pattern ?? query
  }
  return {
    query: query || null,
    url:
      action?.type === 'openPage' || action?.type === 'findInPage'
        ? webUrl(action.url)
        : null,
    results: Array.from(links, ([url, title]) => ({ url, title })),
  }
}
