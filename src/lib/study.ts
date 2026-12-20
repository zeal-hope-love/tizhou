import { useEffect, useState } from 'react'

const STUDY_SECONDS_KEY = 'tizhou.studySeconds.v1'

export function loadStudySeconds(): number {
  try {
    const n = Number(localStorage.getItem(STUDY_SECONDS_KEY))
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
  } catch {
    return 0
  }
}

export function addStudySeconds(seconds: number): number {
  const next = loadStudySeconds() + Math.max(0, Math.floor(seconds))
  try {
    localStorage.setItem(STUDY_SECONDS_KEY, String(next))
  } catch {
    // ignore
  }
  return next
}

/** 累计刷题时长：页面可见时每秒累计，切到后台或离开页面即停止 */
export function useStudyTimer(): void {
  useEffect(() => {
    let last = Date.now()
    const flush = () => {
      const now = Date.now()
      const delta = Math.round((now - last) / 1000)
      last = now
      if (delta > 0 && document.visibilityState === 'visible') addStudySeconds(delta)
    }
    const timer = window.setInterval(flush, 1000)
    const onVisibility = () => {
      last = Date.now()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      flush()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
}

/** 本次练习 / 考试已进行的秒数：从进入页面开始，仅在页面可见时累计；可传入继续练习时的已有秒数 */
export function useSessionSeconds(initialSeconds = 0): number {
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.floor(initialSeconds)))
  useEffect(() => {
    let last = Date.now()
    const tick = () => {
      const now = Date.now()
      if (document.visibilityState !== 'visible') {
        last = now
        return
      }
      const elapsed = now - last
      if (elapsed < 1000) return
      const whole = Math.floor(elapsed / 1000)
      last += whole * 1000
      setSeconds((value) => value + whole)
    }
    const timer = window.setInterval(tick, 250)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  return seconds
}

/** 计时器样式：不足一小时显示 mm:ss，超过一小时显示 h:mm:ss */
export function formatClockDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const secs = seconds % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(secs).padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

export function formatStudyDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (hours > 0) return `${hours} 小时 ${minutes} 分`
  if (minutes > 0) return `${minutes} 分钟`
  return `${seconds} 秒`
}
