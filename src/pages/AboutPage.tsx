import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  ExternalLink,
  Github,
  Globe,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import appIcon from '../assets/app-icon.png'
import { Modal } from '../components/Modal'
import {
  APP_SITE_URL,
  APP_VERSION,
  PLATFORM_LABEL,
  compareVersions,
  detectPlatform,
  fetchLatestVersion,
  supportsUpdateCheck,
  type RemoteVersion,
} from '../lib/update'

interface Props {
  onBack: () => void
  onShowIntro: () => void
}

type Phase = 'checking' | 'latest' | 'available' | 'error'

const REPO_URL = 'https://github.com/zeal-hope-love/tizhou'
const REPO_TEXT = 'github.com/zeal-hope-love/tizhou'
// 注意：不要用 https://appgallery.huawei.com/app/C<appId> 这种 web appId 形式，
// 真机实测会被判「此应用暂不支持在当前设备安装」。bundleName 形式才正常。
const APP_MARKET_URL = 'https://appgallery.huawei.com/app/detail?id=com.tizhou.app'
const APP_MARKET_DEEP = 'store://appgallery.huawei.com/app/detail?id=com.tizhou.app'
const APP_MARKET_TEXT = '华为应用市场'
const INTRO_SITE_URL = 'https://37pfcv8y1ujb9loz0en.traesite.cn'
const INTRO_SITE_TEXT = '37pfcv8y1ujb9loz0en.traesite.cn'

const formatTime = (at: number) =>
  new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })

// 外链卡片：点击先弹确认框，确认后交给浏览器打开（鸿蒙端由原生调用系统浏览器）
function LinkCard({
  icon,
  title,
  subtitle,
  href,
  onOpen,
}: {
  icon: ReactNode
  title: string
  subtitle: string
  href: string
  onOpen: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const body = (
    <>
      {icon}
      <div className="about-source-info">
        <strong>{title}</strong>
        <span className="muted small">{subtitle}</span>
      </div>
    </>
  )
  return (
    <a
      className="about-source about-source-link"
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={onOpen}
    >
      {body}
      <ArrowUpRight className="about-source-arrow" size={18} aria-hidden="true" />
    </a>
  )
}

export function AboutPage({ onBack, onShowIntro }: Props) {
  const platform = detectPlatform()
  const canCheckUpdate = supportsUpdateCheck(platform)

  // 鸿蒙 WebView 内 target="_blank" 不会自动开新窗口，交给原生用系统浏览器打开
  const openExternal = (event: MouseEvent<HTMLAnchorElement>, url: string) => {
    const bridge = window.tizhouHarmony
    if (bridge?.openExternal) {
      event.preventDefault()
      bridge.openExternal(url)
    }
  }

  const [phase, setPhase] = useState<Phase>('checking')
  const [remote, setRemote] = useState<RemoteVersion | null>(null)
  const [error, setError] = useState('')
  const [checkedAt, setCheckedAt] = useState<number | null>(null)
  const aliveRef = useRef(true)
  const [pendingLink, setPendingLink] = useState<{ title: string; url: string } | null>(null)

  const requestExternal = (event: MouseEvent<HTMLAnchorElement>, title: string, url: string) => {
    event.preventDefault()
    setPendingLink({ title, url })
  }

  const confirmExternal = () => {
    if (!pendingLink) return
    const bridge = window.tizhouHarmony
    if (bridge?.openExternal) {
      bridge.openExternal(pendingLink.url)
    } else {
      window.open(pendingLink.url, '_blank', 'noopener,noreferrer')
    }
    setPendingLink(null)
  }

  const check = useCallback(async () => {
    if (!canCheckUpdate) return
    setPhase('checking')
    setError('')
    try {
      const info = await fetchLatestVersion()
      if (!aliveRef.current) return
      setRemote(info)
      setCheckedAt(Date.now())
      setPhase(compareVersions(info.version, APP_VERSION) > 0 ? 'available' : 'latest')
    } catch (err) {
      if (!aliveRef.current) return
      const message = err instanceof Error ? err.message : '检查失败'
      setError(
        /abort|timeout|超时/i.test(message) ? '请求超时，请稍后重试' : '无法连接更新服务器',
      )
      setPhase('error')
    }
  }, [canCheckUpdate])

  useEffect(() => {
    if (!canCheckUpdate) return
    aliveRef.current = true
    void check()
    return () => {
      aliveRef.current = false
    }
  }, [canCheckUpdate, check])

  return (
    <div className="page about-page">
      <div className="page-head">
        <button className="btn btn-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> 返回
        </button>
        <h1>关于</h1>
      </div>

      <section className="card about-hero">
        <div className="about-hero-top">
          <img className="about-logo" src={appIcon} alt="题舟图标" draggable={false} />
          <div className="about-ident">
            <div className="about-name">
              <h2>题舟</h2>
              <span className="about-version">v{APP_VERSION}</span>
            </div>
            <p className="muted small">
              本地优先题库复习助手 · {PLATFORM_LABEL[platform]}
            </p>
          </div>
        </div>
        <p className="about-desc">
          上传题库，自动识别题目与答案；支持答题、背题、模拟考试，题库整理可交给你的 AI Agent。
        </p>
        <div className="about-tags">
          <span>TRAE AI 全国大学生创造力大赛</span>
          <span>学习科研赛道</span>
        </div>
      </section>


      {canCheckUpdate && (
        <section className="card settings-card about-update">
          <div className="settings-head">
            <h2>
              <RefreshCw size={18} /> 版本更新
            </h2>
            <p className="muted small">
              检查最新桌面版本，不影响本机数据。
            </p>
          </div>

          <div className="update-row">
            <div className={`update-state ${phase}`}>
              {phase === 'checking' && (
                <>
                  <RefreshCw size={16} className="spin" /> 正在检查更新…
                </>
              )}
              {phase === 'latest' && (
                <>
                  <CheckCircle2 size={16} /> 当前已是最新版本
                  {checkedAt ? ` · ${formatTime(checkedAt)}` : ''}
                </>
              )}
              {phase === 'available' && (
                <>
                  <Download size={16} /> 发现新版本 v{remote?.version}
                </>
              )}
              {phase === 'error' && (
                <>
                  <AlertCircle size={16} /> {error}
                </>
              )}
            </div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => void check()}
              disabled={phase === 'checking'}
            >
              <RefreshCw size={15} /> 重新检查
            </button>
          </div>

          {phase === 'available' && remote && (
            <div className="update-available">
              {remote.notes && <p>{remote.notes}</p>}
              <div className="update-actions">
                <a
                  className="btn btn-primary btn-sm"
                  href={remote.downloadUrl || APP_SITE_URL}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(event) =>
                    openExternal(event, remote.downloadUrl || APP_SITE_URL)
                  }
                >
                  <Download size={15} /> 获取新版本
                </a>
                {remote.publishedAt && (
                  <span className="muted small">发布于 {remote.publishedAt}</span>
                )}
              </div>
            </div>
          )}

          {phase === 'error' && (
            <p className="muted small">
              网络受限时请稍后重试。
            </p>
          )}
        </section>
      )}

      <section className="card settings-card">
        <div className="settings-head">
          <h2>
            <ShieldCheck size={18} /> 本机数据
          </h2>
          <p className="muted small">
            题库、练习记录和 AI 设置只保存在本机，不上传云端。
          </p>
        </div>
        <p className="muted small">
          换设备：在「设置 → 数据备份」导出，再到新设备合并导入。
        </p>
      </section>

      <section className="card settings-card">
        <div className="settings-head">
          <h2>
            <Github size={18} /> 开源
          </h2>
          <p className="muted small">
            题舟是开源软件，源码托管在 GitHub。
          </p>
        </div>
        <div className="about-sources">
          <LinkCard
            icon={<Github size={22} aria-hidden="true" />}
            title={REPO_TEXT}
            subtitle="GitHub 仓库"
            href={REPO_URL}
            onOpen={(event) => requestExternal(event, REPO_TEXT, REPO_URL)}
          />
          <LinkCard
            icon={<Globe size={22} aria-hidden="true" />}
            title="作品介绍页"
            subtitle={INTRO_SITE_TEXT}
            href={INTRO_SITE_URL}
            onOpen={(event) => requestExternal(event, '作品介绍页', INTRO_SITE_URL)}
          />
          {platform === 'harmony' && (
            <LinkCard
              icon={<Download size={22} aria-hidden="true" />}
              title="华为应用市场"
              subtitle="检查更新 / 前往商店页面"
              href={platform === 'harmony' ? APP_MARKET_DEEP : APP_MARKET_URL}
              onOpen={(event) =>
                requestExternal(
                  event,
                  APP_MARKET_TEXT,
                  platform === 'harmony' ? APP_MARKET_DEEP : APP_MARKET_URL,
                )
              }
            />
          )}
        </div>
        <div className="about-links">
          {platform === 'desktop' && (
            <a
              className="btn btn-ghost btn-sm"
              href={APP_SITE_URL}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={15} /> 访问网页版
            </a>
          )}
          <button className="btn btn-ghost btn-sm" onClick={onShowIntro}>
            <Sparkles size={15} /> 查看功能介绍
          </button>
        </div>
      </section>

      <p className="about-foot muted small">
        题舟 v{APP_VERSION} · 本地优先
      </p>

      <Modal
        open={pendingLink !== null}
        title="即将跳转到外部浏览器"
        onClose={() => setPendingLink(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setPendingLink(null)}>
              取消
            </button>
            <button className="btn btn-primary" onClick={confirmExternal}>
              在浏览器中打开
            </button>
          </>
        }
      >
        <p>
          将在{platform === 'harmony' ? '系统浏览器' : '浏览器'}中打开以下页面。
        </p>
        <p>
          <strong>{pendingLink?.title}</strong>
        </p>
        <p className="muted small" style={{ wordBreak: 'break-all' }}>
          {pendingLink?.url}
        </p>
      </Modal>
    </div>
  )
}
