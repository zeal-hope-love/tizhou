import { useEffect } from 'react'
import {
  ArrowDownToLine,
  BookOpen,
  Cable,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import { detectPlatform, PLATFORM_LABEL, type Platform } from '../lib/update'
import appIcon from '../assets/app-icon.png'

interface Props {
  open: boolean
  onClose: () => void
}

const TITLES: Record<Platform, [string, string]> = {
  harmony: ['把题库装进口袋', '按自己的节奏复习'],
  desktop: ['把题库放到桌面上', '按自己的节奏复习'],
  web: ['打开网页', '就能开始复习'],
}

const LEADS: Record<Platform, string> = {
  harmony: '导入题库，答题 / 背题 / 考试，全部保存在本机。',
  desktop: '导入题库，三种模式复习；数据在本机，可与手机互传。',
  web: '导入题库就能刷题；数据保存在当前浏览器。',
}

const FOOTNOTES: Record<Platform, string> = {
  harmony: '题库仅存本机，可随时导出备份。',
  desktop: 'Esc 关闭；「设置 → 关于」可再看。',
  web: '清理浏览器数据会删除题库，记得导出备份。',
}

// 首次进入的全屏介绍：图标为主、文字为辅，三个平台通用
export function WelcomeIntro({ open, onClose }: Props) {
  const platform = detectPlatform()

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const title = TITLES[platform]
  const features = [
    { icon: <ArrowDownToLine size={22} />, title: '导入', desc: 'Excel / Word / PDF' },
    { icon: <BookOpen size={22} />, title: '三种模式', desc: '答题 · 背题 · 考试' },
    platform === 'harmony'
      ? { icon: <ShieldCheck size={22} />, title: '本地存储', desc: '数据不上传' }
      : { icon: <Sparkles size={22} />, title: 'Agent 整理', desc: '可选，不用也行' },
    platform === 'web'
      ? { icon: <RefreshCw size={22} />, title: '备份', desc: '导出 JSON' }
      : { icon: <Cable size={22} />, title: '同步', desc: '同一 Wi-Fi 互传' },
  ]

  return (
    <div className={`intro-screen intro-${platform}`} role="dialog" aria-modal="true" aria-label="题舟使用介绍">
      <div className="intro-aurora intro-aurora-a" aria-hidden="true" />
      <div className="intro-aurora intro-aurora-b" aria-hidden="true" />

      <header className="intro-top">
        <div className="intro-brand">
          <img className="intro-brand-img" src={appIcon} alt="" draggable={false} />
          <span>题舟</span>
          <span className="intro-badge">{PLATFORM_LABEL[platform]}</span>
        </div>
        <button className="intro-skip" onClick={onClose} aria-label="跳过介绍">
          跳过
          <X size={16} />
        </button>
      </header>

      <main className="intro-body">
        <section className="intro-hero">
          <h1>
            {title[0]}
            <br />
            {title[1]}
          </h1>
          <p className="intro-lead">{LEADS[platform]}</p>
          <p className="intro-footnote">{FOOTNOTES[platform]}</p>
          <button className="btn btn-primary intro-cta" onClick={onClose}>
            开始使用
          </button>
        </section>

        <section className="intro-grid" aria-label="主要功能">
          {features.map((feature) => (
            <article className="intro-feature" key={feature.title}>
              <span className="intro-feature-icon">{feature.icon}</span>
              <div className="intro-feature-text">
                <strong>{feature.title}</strong>
                <p>{feature.desc}</p>
              </div>
            </article>
          ))}
        </section>
      </main>
    </div>
  )
}
