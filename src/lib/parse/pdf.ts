import * as pdfjs from 'pdfjs-dist'
import workerSource from 'pdfjs-dist/build/pdf.worker.min.mjs?raw'

let workerReady = false

function ensureWorker(): void {
  if (workerReady) return
  const blob = new Blob([workerSource], { type: 'text/javascript' })
  pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob)
  workerReady = true
}

interface TextItemLike {
  str?: string
  transform?: number[]
}

export async function extractPdfText(data: ArrayBuffer): Promise<string> {
  ensureWorker()
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise
  const pages: string[] = []
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      const items = content.items as TextItemLike[]
      const lines: { y: number; parts: { x: number; str: string }[] }[] = []
      for (const item of items) {
        if (!item.str || !item.transform) continue
        const x = item.transform[4]
        const y = item.transform[5]
        let line = lines.find((l) => Math.abs(l.y - y) <= 3)
        if (!line) {
          line = { y, parts: [] }
          lines.push(line)
        }
        line.parts.push({ x, str: item.str })
      }
      lines.sort((a, b) => b.y - a.y)
      const pageText = lines
        .map((l) =>
          l.parts
            .sort((a, b) => a.x - b.x)
            .map((p) => p.str)
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim(),
        )
        .filter(Boolean)
        .join('\n')
      pages.push(pageText)
    }
  } finally {
    await doc.destroy()
  }
  return pages.join('\n')
}
