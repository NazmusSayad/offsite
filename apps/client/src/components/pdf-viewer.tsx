import {
  CenterFocusIcon,
  MinusSignIcon,
  PlusSignIcon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { TouchManager } from 'pdfjs-dist'
import type { PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { openPdf, pdfjsViewer } from '@/lib/pdfjs'
import { cn, errorMessage } from '@/lib/utils'

export function PdfViewer(props: { src: string }) {
  const host = useRef<HTMLSpanElement>(null)
  const viewer = useRef<PDFViewer>(null)
  const [failure, setFailure] = useState<{
    src: string
    message: string
  } | null>(null)

  useEffect(() => {
    if (host.current === null) {
      throw new Error('The PDF host is not mounted')
    }
    const element = document.createElement('div')
    element.className =
      'bg-muted/40 absolute inset-0 touch-pan-x touch-pan-y overflow-auto'
    const pages = document.createElement('div')
    pages.className = 'pdfViewer'
    element.append(pages)
    host.current.prepend(element)
    const abort = new AbortController()
    const eventBus = new pdfjsViewer.EventBus()
    const linkService = new pdfjsViewer.PDFLinkService({
      eventBus,
      externalLinkTarget: pdfjsViewer.LinkTarget.BLANK,
    })
    const pdf = new pdfjsViewer.PDFViewer({
      container: element,
      eventBus,
      linkService,
    })
    linkService.setViewer(pdf)
    viewer.current = pdf
    eventBus.on('pagesinit', () => {
      pdf.currentScaleValue = 'auto'
    })

    let pending = 1
    function zoom(factor: number, at: number[], pan: number[] | undefined) {
      pending *= factor
      if (
        Math.round(pdf.currentScale * pending * 100) ===
        Math.round(pdf.currentScale * 100)
      ) {
        return
      }
      pdf.updateScale({
        drawingDelay: 400,
        scaleFactor: pending,
        origin: at,
        pan,
      })
      pending = 1
    }

    element.addEventListener(
      'wheel',
      (event) => {
        if (!event.ctrlKey && !event.metaKey) {
          return
        }
        event.preventDefault()
        zoom(
          Math.exp(-Math.max(-25, Math.min(25, event.deltaY)) / 100),
          containerPoint(element, event.clientX, event.clientY),
          undefined
        )
      },
      { passive: false, signal: abort.signal }
    )
    new TouchManager({
      container: element,
      signal: abort.signal,
      onPinchStart: () => {
        pending = 1
      },
      onPinching: (
        center: number[],
        previous: number,
        distance: number,
        dx: number,
        dy: number
      ) =>
        zoom(
          distance / previous,
          containerPoint(element, center[0], center[1]),
          [dx, dy]
        ),
    })
    const resize = new ResizeObserver(() => {
      if (element.offsetParent !== null && pdf.currentScaleValue === 'auto') {
        pdf.currentScaleValue = 'auto'
      }
    })
    resize.observe(element)

    const task = openPdf(props.src)
    task.promise.then(
      (document) => {
        pdf.setDocument(document)
        linkService.setDocument(document)
      },
      (caught: unknown) => {
        if (!abort.signal.aborted) {
          setFailure({ src: props.src, message: errorMessage(caught) })
        }
      }
    )
    return () => {
      abort.abort()
      resize.disconnect()
      viewer.current = null
      void task.destroy()
      element.remove()
    }
  }, [props.src])

  if (failure !== null && failure.src === props.src) {
    return (
      <span className="text-muted-foreground grid size-full place-items-center p-4 text-sm wrap-anywhere">
        {failure.message}
      </span>
    )
  }
  return (
    <span ref={host} className="relative block size-full">
      <span className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-black/60 p-1 text-white backdrop-blur-sm">
        <Tooltip label="Zoom out">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Zoom out"
            className="rounded-full text-white hover:bg-white/15"
            onClick={() => viewer.current?.decreaseScale()}
          >
            <HugeiconsIcon
              icon={MinusSignIcon}
              className="size-4 text-current"
            />
          </Button>
        </Tooltip>
        <Tooltip label="Zoom in">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Zoom in"
            className="rounded-full text-white hover:bg-white/15"
            onClick={() => viewer.current?.increaseScale()}
          >
            <HugeiconsIcon
              icon={PlusSignIcon}
              className="size-4 text-current"
            />
          </Button>
        </Tooltip>
        <Tooltip label="Fit to screen">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Fit to screen"
            className="rounded-full text-white hover:bg-white/15"
            onClick={() => {
              if (viewer.current !== null) {
                viewer.current.currentScaleValue = 'auto'
              }
            }}
          >
            <HugeiconsIcon
              icon={CenterFocusIcon}
              className="size-4 text-current"
            />
          </Button>
        </Tooltip>
      </span>
    </span>
  )
}

function containerPoint(
  element: HTMLDivElement,
  clientX: number,
  clientY: number
) {
  const box = element.getBoundingClientRect()
  return [
    clientX - box.left + element.offsetLeft,
    clientY - box.top + element.offsetTop,
  ]
}

export function PdfThumbnail(props: { src: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [drawn, setDrawn] = useState<string | null>(null)
  const [failure, setFailure] = useState<{
    src: string
    message: string
  } | null>(null)

  useEffect(() => {
    const element = canvas.current
    if (element === null) {
      throw new Error('The PDF thumbnail canvas is not mounted')
    }
    let current = true
    const task = openPdf(props.src)
    async function draw(target: HTMLCanvasElement) {
      const document = await task.promise
      const page = await document.getPage(1)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({
        scale: Math.min(480 / base.width, 480 / base.height) * devicePixelRatio,
      })
      target.width = Math.floor(viewport.width)
      target.height = Math.floor(viewport.height)
      await page.render({ canvas: target, viewport }).promise
      if (current) {
        setDrawn(props.src)
      }
    }
    draw(element).catch((caught: unknown) => {
      if (current) {
        setFailure({ src: props.src, message: errorMessage(caught) })
      }
    })
    return () => {
      current = false
      void task.destroy()
    }
  }, [props.src])

  if (failure !== null && failure.src === props.src) {
    return (
      <span className="bg-popover text-muted-foreground block max-w-72 px-3 py-2 text-xs wrap-anywhere">
        {failure.message}
      </span>
    )
  }
  return (
    <>
      {drawn !== props.src && (
        <span className="bg-popover text-muted-foreground block px-3 py-2 text-xs">
          Loading…
        </span>
      )}
      <canvas
        ref={canvas}
        className={cn(
          'block max-h-[min(24rem,45dvh)] max-w-[min(30rem,90vw)] bg-white',
          drawn !== props.src && 'hidden'
        )}
      />
    </>
  )
}
