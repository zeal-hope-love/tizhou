import http from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.resolve(__dirname, '..', 'dist')
const port = Number(process.env.PORT || 8787)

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

function serveStatic(req, res) {
  if (!existsSync(distDir)) {
    res.statusCode = 503
    res.setHeader('content-type', 'text/plain; charset=utf-8')
    res.end('未找到 dist 目录，请先运行 npm run build，再启动静态服务器。')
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

const server = http.createServer(serveStatic)

server.listen(port, () => {
  console.log(`题舟静态服务已启动：http://localhost:${port}`)
  console.log('网页版不支持 Agent 本地接口，题库整理请在桌面版进行，或使用「导入」页的 JSON 导入。')
})
