import '@/styles/pdf-viewer.css'
import * as pdfjs from 'pdfjs-dist'

pdfjs.GlobalWorkerOptions.workerSrc = (
  await import('pdfjs-dist/build/pdf.worker.min.mjs?worker&url')
).default
Object.assign(globalThis, { pdfjsLib: pdfjs })

export const pdfjsViewer = await import('pdfjs-dist/web/pdf_viewer.mjs')

export function openPdf(src: string) {
  return pdfjs.getDocument({
    url: src,
    cMapUrl: new URL('/pdfjs/cmaps/', location.href).href,
    iccUrl: new URL('/pdfjs/iccs/', location.href).href,
    standardFontDataUrl: new URL('/pdfjs/standard_fonts/', location.href).href,
    wasmUrl: new URL('/pdfjs/wasm/', location.href).href,
  })
}
