import http from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.resolve(__dirname, '..', 'dist')
const port = Number(process.env.PORT || 8787)
const target = (process.env.AI_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, '')
const apiKey = process.env.AI_API_KEY || ''

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
}

async function handleProxy(req, res) {
  cors(res)
  const suffix = req.url.replace(/^\/api\/ai/, '')
  const targetUrl = `${target}${suffix}`

  const chunks = []
  for await (const chunk of req) chunks.push(chunk)

  const headers = { 'content-type': req.headers['content-type'] || 'application/json' }
  if (apiKey) headers.authorization = `Bearer ${apiKey}`
  else if (req.headers.authorization) headers.authorization = req.headers.authorization

  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
    })
    res.statusCode = upstream.status
    res.setHeader('content-type', upstream.headers.get('content-type') || 'application/json')
    res.end(Buffer.from(await upstream.arrayBuffer()))
  } catch (err) {
    res.statusCode = 502
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ error: { message: `代理请求失败：${err.message}` } }))
  }
}

function serveStatic(req, res) {
  if (!existsSync(distDir)) {
    res.statusCode = 503
    res.setHeader('content-type', 'text/plain; charset=utf-8')
    res.end('未找到 dist 目录，请先运行 npm run build，再启动代理服务器。')
    return
  }

  const urlPath = decodeURIComponent((req.url || '/').split('?')[0])
  let filePath = path.join(distDir, urlPath)
  if (!filePath.startsWith(distDir)) {
    res.statusCode = 403
    res.end('Forbidden')
    return
  }

  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = path.join(distDir, 'index.html')
  }
  if (!existsSync(filePath)) {
    res.statusCode = 404
    res.end('Not Found')
    return
  }

  const ext = path.extname(filePath).toLowerCase()
  res.setHeader('content-type', MIME[ext] || 'application/octet-stream')
  createReadStream(filePath).pipe(res)
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    cors(res)
    res.statusCode = 204
    res.end()
    return
  }
  if ((req.url || '').startsWith('/api/ai')) {
    handleProxy(req, res)
    return
  }
  serveStatic(req, res)
})

server.listen(port, () => {
  console.log(`题舟服务已启动：http://localhost:${port}`)
  console.log(`AI 代理路径：/api/ai → ${target}${apiKey ? '（已配置服务端密钥）' : '（未配置 AI_API_KEY，使用前端传入的密钥）'}`)
})
