import DOMPurify from 'dompurify'
import { useLayoutEffect, useMemo } from 'react'

export function SvgImage(props: {
  code: string
  onError: (code: string) => void
}) {
  const svg = useMemo(() => sanitizeSvg(props.code), [props.code])
  const code = props.code
  const onError = props.onError

  useLayoutEffect(() => {
    if (svg === null) {
      onError(code)
    }
  }, [svg, code, onError])

  if (svg === null) {
    return null
  }
  return (
    <span
      className="flex w-full justify-center [&>svg]:h-auto [&>svg]:max-h-[min(30rem,70dvh)] [&>svg]:max-w-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}

function sanitizeSvg(code: string) {
  const fragment = DOMPurify.sanitize(code, {
    FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset'],
    FORBID_TAGS: ['a', 'image', 'foreignObject', 'style'],
    USE_PROFILES: { svg: true, svgFilters: true },
    RETURN_DOM_FRAGMENT: true,
  })
  return fragment.children.length === 1 &&
    fragment.firstElementChild instanceof SVGSVGElement
    ? fragment.firstElementChild.outerHTML
    : null
}
