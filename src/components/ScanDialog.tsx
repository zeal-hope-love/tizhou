import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { X } from 'lucide-react'

interface Props {
  onResult: (text: string) => void
  onClose: () => void
}

// 网页端摄像头扫码：手机浏览器也能直接扫另一台设备的连接二维码
export function ScanDialog({ onResult, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let stream: MediaStream | null = null
    let raf = 0
    let stopped = false
    const canvas = document.createElement('canvas')

    const tick = () => {
      if (stopped) return
      const video = videoRef.current
      if (video && video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const code = jsQR(image.data, image.width, image.height)
          if (code?.data) {
            stopped = true
            onResult(code.data.trim())
            return
          }
        }
      }
      raf = requestAnimationFrame(tick)
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('当前浏览器不支持摄像头扫码，请改用粘贴连接码')
      return
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' } })
      .then((mediaStream) => {
        if (stopped) {
          mediaStream.getTracks().forEach((track) => track.stop())
          return
        }
        stream = mediaStream
        const video = videoRef.current
        if (video) {
          video.srcObject = mediaStream
          void video.play()
          raf = requestAnimationFrame(tick)
        }
      })
      .catch(() => setError('无法打开摄像头，请检查权限或改用粘贴连接码'))

    return () => {
      stopped = true
      cancelAnimationFrame(raf)
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [onResult])

  return (
    <div className="scan-backdrop">
      <div className="scan-card">
        <div className="scan-head">
          <strong>扫描连接二维码</strong>
          <button className="icon-btn" onClick={onClose} aria-label="关闭扫码">
            <X size={18} />
          </button>
        </div>
        {error ? (
          <p className="muted small scan-error">{error}</p>
        ) : (
          <>
            <div className="scan-view">
              <video ref={videoRef} playsInline muted />
            </div>
            <p className="muted small">把另一台设备的二维码放进取景框内，识别后会自动配对</p>
          </>
        )}
      </div>
    </div>
  )
}
