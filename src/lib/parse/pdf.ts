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

export interface PdfExtractResult {
  text: string
  /** 页面绘制指令里是否出现图片（图片型 / 图文混合型 PDF） */
  hasImages: boolean
}

export async function analyzePdf(data: ArrayBuffer): Promise<PdfExtractResult> {
  ensureWorker()
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise
  const pages: string[] = []
  let hasImages = false
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      if (!hasImages) {
        try {
          const operatorList = await page.getOperatorList()
          const imageOps = [
            pdfjs.OPS.paintImageXObject,
            pdfjs.OPS.paintInlineImageXObject,
            pdfjs.OPS.paintImageMaskXObject,
            pdfjs.OPS.paintImageXObjectRepeat,
            pdfjs.OPS.paintImageMaskXObjectRepeat,
            pdfjs.OPS.paintSolidColorImageMask,
          ]
          if (operatorList.fnArray.some((fn: number) => imageOps.includes(fn))) hasImages = true
        } catch {
          // 读取绘制指令失败时不影响文字提取
        }
      }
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
  return { text: pages.join('\n'), hasImages }
}

export async function extractPdfText(data: ArrayBuffer): Promise<string> {
  return (await analyzePdf(data)).text
}
