import type { QuestionDraft } from '../../types'
import { parseSpreadsheet } from './spreadsheet'
import { parseTextQuestions } from './text'
import { extractDocxText } from './docx'
import { extractPdfText } from './pdf'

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

  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
    questions = parseSpreadsheet(data)
  } else if (ext === 'docx') {
    const text = await extractDocxText(data)
    questions = parseTextQuestions(text)
  } else if (ext === 'doc') {
    throw new Error('暂不支持 .doc 旧格式，请用 Word 另存为 .docx 后再导入')
  } else if (ext === 'pdf') {
    const text = await extractPdfText(data)
    if (text.replace(/\s/g, '').length < 20) {
      throw new Error(
        '这个 PDF 没有文字层（图片型或扫描件），暂时无法识别。请改用文字版 PDF，或先把内容转成 Word / Excel / 文本后再导入。',
      )
    }
    questions = parseTextQuestions(text)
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
  const missing = questions.filter((q) => !q.answer).length
  if (missing > 0) {
    warnings.push(`${missing} 道题未识别到答案，可在预览中逐题编辑补充`)
  }
  return { sourceName: name, questions, warnings }
}
