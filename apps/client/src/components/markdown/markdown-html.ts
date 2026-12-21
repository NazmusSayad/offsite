type MarkdownNode = {
  type: string
  value?: string
  children?: MarkdownNode[]
}

const voidTags = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
])

export function remarkUnclosedHtml() {
  return (tree: MarkdownNode) => {
    function visit(node: MarkdownNode) {
      if (node.children === undefined) {
        return
      }
      const children = node.children
      children.forEach((child, index) => {
        visit(child)
        if (child.type !== 'html') {
          return
        }
        const tag = /^<([a-z][\w-]*)\b[^>]*?(\/?)>$/i.exec(child.value ?? '')
        if (
          tag === null ||
          tag[2] === '/' ||
          voidTags.has(tag[1].toLowerCase())
        ) {
          return
        }
        const closing = new RegExp(`^</${tag[1]}\\s*>$`, 'i')
        const closed = children
          .slice(index + 1)
          .some(
            (sibling) =>
              sibling.type === 'html' && closing.test(sibling.value ?? '')
          )
        if (!closed) {
          child.type = 'text'
        }
      })
    }
    visit(tree)
  }
}

type HtmlNode = {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HtmlNode[]
}

const imageBlocks = new Set([
  'p',
  'div',
  'li',
  'td',
  'th',
  'figure',
  'center',
  'blockquote',
])

export function rehypeStandaloneImages() {
  return (tree: HtmlNode) => {
    function visit(node: HtmlNode) {
      if (
        node.type === 'root' ||
        (node.tagName !== undefined && imageBlocks.has(node.tagName))
      ) {
        const embed = soleEmbed(node)
        if (embed !== null) {
          embed.properties = { ...embed.properties, dataStandalone: true }
        }
      }
      node.children?.forEach(visit)
    }
    visit(tree)
  }
}

function soleEmbed(node: HtmlNode): HtmlNode | null {
  const children = (node.children ?? []).filter(
    (child) => !(child.type === 'text' && child.value?.trim() === '')
  )
  if (children.length !== 1) {
    return null
  }
  const only = children[0]
  if (only.tagName === 'img' || only.tagName === 'a') {
    return only
  }
  if (only.tagName === 'strong' || only.tagName === 'em') {
    return soleEmbed(only)
  }
  return null
}

const blockTags = new Set([
  'blockquote',
  'details',
  'div',
  'dl',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'ul',
])

export function rehypeTaskText() {
  return (tree: HtmlNode) => {
    function visit(node: HtmlNode) {
      node.children?.forEach(visit)
      const className = node.properties?.className
      if (
        node.tagName !== 'li' ||
        !Array.isArray(className) ||
        !className.includes('task-list-item')
      ) {
        return
      }
      const first = node.children?.find((child) => child.type === 'element')
      const holder = first?.tagName === 'p' ? first : node
      const children = holder.children ?? []
      const box = children.findIndex((child) => child.type === 'element')
      if (children[box]?.tagName !== 'input') {
        return
      }
      const block = children.findIndex(
        (child, index) =>
          index > box &&
          child.tagName !== undefined &&
          blockTags.has(child.tagName)
      )
      const end = block === -1 ? children.length : block
      holder.children = [
        ...children.slice(0, box + 1),
        {
          type: 'element',
          tagName: 'span',
          properties: { dataTaskText: true },
          children: children.slice(box + 1, end),
        },
        ...children.slice(end),
      ]
    }
    visit(tree)
  }
}
