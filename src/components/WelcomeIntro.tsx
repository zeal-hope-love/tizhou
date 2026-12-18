import { useEffect } from 'react'
import {
  ArrowDownToLine,
  BookOpen,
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

const TITLES: Record<Platform, { line1: string; line2: string }> = {
  harmony: { line1: '把题库装进口袋', line2: '按自己的节奏复习' },
  desktop: { line1: '把题库放到桌面上', line2: '按自己的节奏复习' },
  web: { line1: '打开网页', line2: '就能开始复习' },
}

const LEADS: Record<Platform, string> = {
  harmony:
    '从 Excel、Word、PDF 导入题库，自动识别题目与答案。题库和进度只保存在手机，随时可以导出备份。',
  desktop:
    '在 Windows 上导入题库，用答题、背题、模拟考试三种模式复习。数据保存在本机，也能和手机互相同步。',
  web:
    '免安装，打开网页就能导入题库、刷题和模拟考试。数据保存在当前浏览器，可随时导出 JSON 备份。',
}

const FOOTNOTES: Record<Platform, string> = {
  harmony: '题库与答题记录仅保存在本机，可在设置中导出或删除。',
  desktop: '按 Esc 可关闭介绍；之后可在「设置 → 关于 → 查看功能介绍」重新打开。',
  web: '数据保存在当前浏览器，清理浏览器数据会一并删除题库。',
}

// 首次进入的全屏介绍引导：按网页 / 桌面 / 鸿蒙三种形态做布局适配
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
    {
      icon: <ArrowDownToLine size={20} />,
      title: '导入题库',
      desc: 'Excel / Word / PDF / CSV，自动识别题干、选项和答案',
    },
    {
      icon: <BookOpen size={20} />,
      title: '三种复习模式',
      desc: '答题练习、背题、模拟考试，进度自动保存',
    },
    platform === 'harmony'
      ? {
          icon: <ShieldCheck size={20} />,
          title: '本地优先',
          desc: '题库和练习记录只保存在本机，不收集个人信息',
        }
      : {
          icon: <Sparkles size={20} />,
          title: 'Agent 整理题库',
          desc: '接入你自己的 AI Agent，校对答案、补解析、写记忆技巧',
        },
    {
      icon: <RefreshCw size={20} />,
      title: '备份与同步',
      desc:
        platform === 'harmony'
          ? '局域网设备直连，两台设备确认后互传题库，不经过服务器'
          : '导出 JSON 备份，或在手机、电脑之间点对点同步',
    },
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
            {title.line1}
            <br />
            {title.line2}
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
