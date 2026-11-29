import { lazy, Suspense } from 'react'
import type { Document } from '@/features/files/document'

const PdfViewer = lazy(async () => ({
  default: (await import('@/components/pdf-viewer')).PdfViewer,
}))

const ZoomableImage = lazy(async () => ({
  default: (await import('@/components/zoomable-image')).ZoomableImage,
}))

export function DocumentMedia(props: { document: Document; path: string }) {
  if (props.document.status === 'pdf') {
    return (
      <Suspense>
        <PdfViewer src={props.document.src} />
      </Suspense>
    )
  }
  if (props.document.status === 'image') {
    return (
      <Suspense>
        <ZoomableImage src={props.document.src} alt={props.path} />
      </Suspense>
    )
  }
  return null
}
