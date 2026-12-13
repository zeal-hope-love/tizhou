import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import pkg from './package.json'

export default defineConfig(({ mode }) => {
  const single = mode === 'single'
  return {
    plugins: [react(), ...(single ? [viteSingleFile()] : [])],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    server: {
      port: 5173,
      watch: {
        // 打包产物与构建输出不参与热更新监听，避免 Windows 文件锁导致 watcher 崩溃
        ignored: ['**/release/**', '**/dist/**', '**/dist-single/**'],
      },
    },
    build: {
      outDir: single ? 'dist-single' : 'dist',
      chunkSizeWarningLimit: 8000,
      assetsInlineLimit: single ? 100_000_000 : 4096,
    },
  }
})
