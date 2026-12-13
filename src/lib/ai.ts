import type { AISettings, QOption, QType } from '../types'
import { sanitizeAnswer } from './utils'

export interface AIQuestionItem {
  id: string
  type: QType
  stem: string
  options: QOption[]
  answer: string
}

export interface AIFillResult {
  id: string
  answer: string
  explanation: string
  type?: QType
}

const VALID_TYPES: QType[] = ['single', 'multiple', 'judge', 'fill', 'short']

export async function chatCompletion(
  settings: AISettings,
  messages: { role: string; content: string }[],
  opts?: { maxTokens?: number; timeoutMs?: number },
): Promise<string> {
  const base = settings.baseUrl.trim().replace(/\/+$/, '')
  if (!base) throw new Error('请先在设置中填写 AI 接口地址')
  if (!settings.model.trim()) throw new Error('请先在设置中填写模型名称')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), opts?.timeoutMs ?? 90_000)
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(settings.apiKey.trim()
          ? { Authorization: `Bearer ${settings.apiKey.trim()}` }
          : {}),
      },
      body: JSON.stringify({
        model: settings.model.trim(),
        messages,
        temperature: 0.2,
        max_tokens: opts?.maxTokens ?? 4096,
        stream: false,
      }),
      signal: controller.signal,
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new Error(
        `AI 接口返回 ${res.status}${detail ? `：${detail.slice(0, 180)}` : ''}`,
      )
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[]
    }
    const content = json.choices?.[0]?.message?.content ?? ''
    if (!content.trim()) throw new Error('AI 返回内容为空')
    return content
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('AI 请求超时，请检查网络或接口地址')
    }
    if (err instanceof TypeError) {
      throw new Error('无法连接 AI 接口，可能是网络异常或浏览器跨域限制（CORS）')
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

function parseAIItems(raw: string): AIFillResult[] {
  let text = raw.trim()
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) text = fence[1].trim()

  const candidates: unknown[] = []
  try {
    candidates.push(JSON.parse(text))
  } catch {
    const a = text.indexOf('{')
    const b = text.lastIndexOf('}')
    if (a >= 0 && b > a) {
      try {
        candidates.push(JSON.parse(text.slice(a, b + 1)))
      } catch {
        // ignore
      }
    }
    const arrA = text.indexOf('[')
    const arrB = text.lastIndexOf(']')
    if (arrA >= 0 && arrB > arrA) {
      try {
        candidates.push(JSON.parse(text.slice(arrA, arrB + 1)))
      } catch {
        // ignore
      }
    }
  }

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate as AIFillResult[]
    if (candidate && typeof candidate === 'object') {
      const obj = candidate as Record<string, unknown>
      for (const key of ['items', 'data', 'questions', 'results']) {
        if (Array.isArray(obj[key])) return obj[key] as AIFillResult[]
      }
    }
  }
  throw new Error('AI 返回格式无法解析，请重试')
}

export async function fillMissingAnswers(
  settings: AISettings,
  items: AIQuestionItem[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ results: AIFillResult[]; errors: string[] }> {
  const total = items.length
  const results: AIFillResult[] = []
  const errors: string[] = []
  const size = Math.max(1, Math.min(20, settings.batchSize || 8))

  for (let i = 0; i < items.length; i += size) {
    const chunk = items.slice(i, i + size)
    const payload = chunk.map((it) => ({
      id: it.id,
      type: it.type,
      stem: it.stem,
      options: it.options.map((o) => `${o.key}. ${o.text}`),
      currentAnswer: it.answer || undefined,
    }))
    const prompt = `请补全下列题目的答案。\n${JSON.stringify(payload, null, 2)}\n\n要求：\n1. 只输出 JSON，格式为 {"items":[{"id":"题目id","answer":"答案","explanation":"简要解析","type":"single|multiple|judge|fill|short"}]}\n2. 选择题答案用大写字母表示，多选连写，如 "A"、"ABD"\n3. 判断题答案只用 "对" 或 "错"\n4. 填空/简答题给出简洁准确的参考答案\n5. 已有答案若正确请保留；拿不准时仍给出你认为最可能的答案\n6. 不要输出 JSON 以外的任何文字`

    try {
      const raw = await chatCompletion(
        settings,
        [
          { role: 'system', content: '你是一位严谨的题库答案解析老师，熟悉各学科考试。' },
          { role: 'user', content: prompt },
        ],
        { maxTokens: 4096 },
      )
      const parsed = parseAIItems(raw)
      for (const it of chunk) {
        const hit = parsed.find((p) => String(p.id) === it.id)
        if (!hit) continue
        const rawAnswer = String(hit.answer ?? '').trim()
        if (!rawAnswer) continue
        const aiType = VALID_TYPES.includes(hit.type as QType)
          ? (hit.type as QType)
          : undefined
        const type = aiType ?? it.type
        results.push({
          id: it.id,
          answer: sanitizeAnswer(rawAnswer, type),
          explanation: String(hit.explanation ?? '').trim(),
          type: aiType,
        })
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err))
    }
    onProgress?.(Math.min(i + size, total), total)
  }

  return { results, errors }
}

export async function fillOneAnswer(
  settings: AISettings,
  item: AIQuestionItem,
): Promise<AIFillResult | null> {
  const { results, errors } = await fillMissingAnswers(settings, [item])
  if (errors.length && !results.length) throw new Error(errors[0])
  return results[0] ?? null
}

export async function testAIConnection(settings: AISettings): Promise<string> {
  const content = await chatCompletion(
    settings,
    [{ role: 'user', content: '只回复两个字：可用' }],
    { maxTokens: 16, timeoutMs: 30_000 },
  )
  return content.trim()
}
