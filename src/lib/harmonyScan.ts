export function canUseHarmonyScan(): boolean {
  return Boolean(window.tizhouHarmony?.startScan)
}

/**
 * 鸿蒙系统扫码：调用 Scan Kit 默认扫码界面，结果通过
 * window.__tizhouScanResult 回传（包含成功、取消和失败）。
 */
export function scanWithHarmony(): Promise<string> {
  const bridge = window.tizhouHarmony
  if (!bridge?.startScan) {
    return Promise.reject(new Error('当前环境不支持系统扫码'))
  }

  return new Promise((resolve, reject) => {
    let timer = 0

    const cleanup = () => {
      window.clearTimeout(timer)
      if (window.__tizhouScanResult === handler) {
        window.__tizhouScanResult = undefined
      }
    }

    const handler = (payload: HarmonyScanPayload) => {
      cleanup()
      if (payload.ok && payload.text.trim()) {
        resolve(payload.text.trim())
      } else {
        reject(new Error(payload.error || '扫码已取消'))
      }
    }

    window.__tizhouScanResult = handler
    timer = window.setTimeout(() => {
      cleanup()
      reject(new Error('扫码超时，请重试'))
    }, 120000)

    try {
      bridge.startScan?.()
    } catch (err) {
      cleanup()
      reject(err instanceof Error ? err : new Error(String(err)))
    }
  })
}
