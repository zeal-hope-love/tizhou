import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

interface Props {
  text: string
  size?: number
}

// 把连接码渲染成二维码，手机扫码即可代替复制粘贴
export function QrCode({ text, size = 232 }: Props) {
  const [src, setSrc] = useState('')

  useEffect(() => {
    let alive = true
    if (!text) {
      setSrc('')
      return
    }
    QRCode.toDataURL(text, {
      margin: 1,
      width: size,
      errorCorrectionLevel: 'L',
      color: { dark: '#101322', light: '#ffffff' },
    })
      .then((url) => {
        if (alive) setSrc(url)
      })
      .catch(() => {
        if (alive) setSrc('')
      })
    return () => {
      alive = false
    }
  }, [text, size])

  if (!src) return null
  return (
    <img
      className="sync-qr"
      src={src}
      width={size}
      height={size}
      alt="连接二维码"
      draggable={false}
    />
  )
}
