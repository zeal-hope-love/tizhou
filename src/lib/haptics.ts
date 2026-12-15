// 答题时的轻触反馈：鸿蒙交给原生震动，其他平台用 Web Vibration API
export function tapFeedback(duration = 10) {
  try {
    const bridge = window.tizhouHarmony
    if (bridge?.vibrate) {
      bridge.vibrate(duration)
      return
    }
    navigator.vibrate?.(duration)
  } catch {
    // 设备不支持震动时静默忽略
  }
}
