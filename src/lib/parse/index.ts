import type { QuestionDraft } from '../../types'
import { parseSpreadsheet } from './spreadsheet'
import { parseTextQuestions } from './text'
import { extractDocxText } from './docx'
import { analyzePdf } from './pdf'

export interface ParseResult {
  sourceName: string
  questions: QuestionDraft[]
  warnings: string[]
}

export async function parseFile(file: File): Promise<ParseResult> {
  const name = file.name
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  const data = await file.arrayBuffer()
  let questions: QuestionDraft[] = []
  let pdfHasImages = false

  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
    questions = parseSpreadsheet(data)
  } else if (ext === 'docx') {
    const text = await extractDocxText(data)
    questions = parseTextQuestions(text)
  } else if (ext === 'doc') {
    throw new Error('暂不支持 .doc 旧格式，请用 Word 另存为 .docx 后再导入')
  } else if (ext === 'pdf') {
    let text = ''
    try {
      const pdfResult = await analyzePdf(data)
      text = pdfResult.text
      pdfHasImages = pdfResult.hasImages
    } catch (err) {
      const detail = err instanceof Error && err.message ? `（${err.message}）` : ''
      throw new Error(`PDF 文件读取失败，可能已损坏或已加密，请换一个文件再试${detail}`)
    }
    if (text.replace(/\s/g, '').length < 20) {
      throw new Error(
        '没有识别到文字，可能是图片 PDF（扫描件）',
      )
    }
    questions = parseTextQuestions(text)
    if (!questions.length) {
      throw new Error(
        '这个 PDF 有文字层，但没有识别出题目：请检查是否每道题以「1.」「2、」等编号开头、答案行以「答案：」开头，或直接使用 Excel 模板导入',
      )
    }
  } else if (ext === 'txt' || ext === 'md') {
    const text = new TextDecoder('utf-8').decode(data)
    questions = parseTextQuestions(text)
  } else {
    throw new Error(
      `不支持的文件格式：.${ext || '未知'}（支持 xlsx / xls / csv / docx / pdf / txt）`,
    )
  }

  if (!questions.length) {
    throw new Error(
      '没有识别出题目，请检查文档格式：每道题以「1.」「2、」等编号开头，答案行以「答案：」开头，或直接使用 Excel 模板导入',
    )
  }

  const warnings: string[] = []
  if (pdfHasImages) {
    warnings.push('这个 PDF 里还有图片内容，只识别了文字层，图片里的题目可能没有导入')
  }
  const missing = questions.filter((q) => !q.answer).length
  if (missing > 0) {
    warnings.push(`${missing} 道题未识别到答案，可在预览中逐题编辑补充`)
  }
  return { sourceName: name, questions, warnings }
}
