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
  Trophy,
} from 'lucide-react'
import appIcon from '../assets/app-icon.png'
import { formatStudyDuration, loadStudySeconds } from '../lib/study'
import type { Bank } from '../types'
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
  banks: Bank[]
  onBack: () => void
  onShowIntro: () => void
}

const TIERS = [
  { at: 0, title: '等待启航' },
  { at: 1, title: '初出茅庐' },
  { at: 50, title: '小试牛刀' },
  { at: 200, title: '刷题达人' },
  { at: 500, title: '题海领航' },
  { at: 1000, title: '题海宗师' },
]

type Phase = 'checking' | 'latest' | 'available' | 'error'

const REPO_URL = 'https://github.com/zeal-hope-love/tizhou'
const REPO_TEXT = 'github.com/zeal-hope-love/tizhou'
const INTRO_SITE_URL = 'https://37pfcv8y1ujb9loz0en.traesite.cn'
const INTRO_SITE_TEXT = '37pfcv8y1ujb9loz0en.traesite.cn'

const formatTime = (at: number) =>
  new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })

// 外链卡片：传入 href 时整张卡片可点击并在右侧显示外链箭头；鸿蒙端不传 href，只做静态展示
function LinkCard({
  icon,
  title,
  subtitle,
  href,
}: {
  icon: ReactNode
  title: string
  subtitle: string
  href?: string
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
  if (!href) return <div className="about-source">{body}</div>
  return (
    <a className="about-source about-source-link" href={href} target="_blank" rel="noreferrer">
      {body}
      <ArrowUpRight className="about-source-arrow" size={18} aria-hidden="true" />
    </a>
  )
}

export function AboutPage({ banks, onBack, onShowIntro }: Props) {
  const platform = detectPlatform()
  const canCheckUpdate = supportsUpdateCheck(platform)
  // 鸿蒙端按单机应用收敛，外链只展示不可点击；网页版与桌面版恢复跳转
  const canOpenLinks = platform !== 'harmony'

  const totalAnswered = banks.reduce(
    (sum, bank) => sum + bank.questions.reduce((n, q) => n + q.seenCount, 0),
    0,
  )
  const totalCorrect = banks.reduce(
    (sum, bank) => sum + bank.questions.reduce((n, q) => n + q.correctCount, 0),
    0,
  )
  const practiced = banks.reduce(
    (sum, bank) => sum + bank.questions.filter((q) => q.seenCount > 0).length,
    0,
  )
  const wrongCount = banks.reduce(
    (sum, bank) => sum + bank.questions.filter((q) => q.wrong).length,
    0,
  )
  const accuracy = totalAnswered ? Math.round((totalCorrect / totalAnswered) * 100) : 0
  const tier = [...TIERS].reverse().find((item) => totalAnswered >= item.at) ?? TIERS[0]
  const nextTier = TIERS.find((item) => item.at > totalAnswered)
  const studySeconds = loadStudySeconds()
  const tierProgress = nextTier
    ? Math.min(
        100,
        Math.round(((totalAnswered - tier.at) / (nextTier.at - tier.at)) * 100),
      )
    : 100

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
          上传题库，自动识别题目与答案；题库整理可以交给你自己的 AI Agent，用答题、背题、模拟考试三种模式高效复习。
        </p>
        <div className="about-tags">
          <span>TRAE AI 全国大学生创造力大赛</span>
          <span>学习科研赛道</span>
        </div>
      </section>

      <section className="card settings-card achievement-card">
        <div className="settings-head achievement-head">
          <h2>
            <Trophy size={18} /> 刷题成就
          </h2>
          <span className="achievement-tier">{tier.title}</span>
        </div>
        <p className="muted small">从第一次作答开始累计，记录只保存在本机。</p>

        <div className="achievement-hero">
          <div className="achievement-hero-glow" aria-hidden="true" />
          <div className="achievement-hero-main">
            <span className="achievement-hero-label">累计刷题时长</span>
            <strong>{formatStudyDuration(studySeconds)}</strong>
            <span className="achievement-hero-sub">
              刷过 {practiced} 道题 · 累计作答 {totalAnswered} 次
            </span>
          </div>
          <div className="achievement-hero-side">
            <span>当前称号「{tier.title}」</span>
            <strong>{nextTier ? `再答 ${nextTier.at - totalAnswered} 题升级` : '已到最高称号'}</strong>
            <div className="achievement-hero-bar" aria-hidden="true">
              <span style={{ width: `${tierProgress}%` }} />
            </div>
          </div>
        </div>

        <div className="achievement-grid achievement-grid-rich">
          <div className="achievement-stat">
            <span className="achievement-stat-label">练过题数</span>
            <strong>{practiced}</strong>
            <span className="achievement-stat-unit">道</span>
          </div>
          <div className="achievement-stat">
            <span className="achievement-stat-label">累计答对</span>
            <strong>{totalCorrect}</strong>
            <span className="achievement-stat-unit">次</span>
          </div>
          <div className="achievement-stat">
            <span className="achievement-stat-label">正确率</span>
            <strong>
              {accuracy}
              <em>%</em>
            </strong>
            <span className="achievement-stat-unit">总正确率</span>
          </div>
          <div className="achievement-stat achievement-stat-err">
            <span className="achievement-stat-label">错题</span>
            <strong>{wrongCount}</strong>
            <span className="achievement-stat-unit">道</span>
          </div>
        </div>

        <p className="achievement-next muted small">
          {totalAnswered === 0
            ? '还没有答题记录，去题库练一道就能点亮第一个称号。'
            : nextTier
              ? `再答 ${nextTier.at - totalAnswered} 题，解锁「${nextTier.title}」`
              : '已经解锁最高称号，继续保持。'}
        </p>
      </section>
      
      {canCheckUpdate && (
        <section className="card settings-card about-update">
          <div className="settings-head">
            <h2>
              <RefreshCw size={18} /> 版本更新
            </h2>
            <p className="muted small">
              从发布站点获取最新桌面版信息，不影响本机题库与练习记录。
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
              检查的是发布站点的版本清单，网络受限时可稍后重试。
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
            题库、练习记录和 AI 设置默认只保存在本机，不经过云端服务器。
          </p>
        </div>
        <p className="muted small">
          换设备时，在「设置 → 数据备份」导出备份包，再到新设备合并导入即可。
        </p>
      </section>

      <section className="card settings-card">
        <div className="settings-head">
          <h2>
            <Github size={18} /> 开源
          </h2>
          <p className="muted small">
            {canOpenLinks
              ? '题舟是开源软件，源码托管在 GitHub，点击下方卡片即可查看。'
              : '题舟是开源软件，源码托管在 GitHub，可在 GitHub 搜索仓库名查看。'}
          </p>
        </div>
        <div className="about-sources">
          <LinkCard
            icon={<Github size={22} aria-hidden="true" />}
            title={REPO_TEXT}
            subtitle="GitHub 仓库 · zeal-hope-love/tizhou"
            href={canOpenLinks ? REPO_URL : undefined}
          />
          <LinkCard
            icon={<Globe size={22} aria-hidden="true" />}
            title="作品介绍页"
            subtitle={INTRO_SITE_TEXT}
            href={canOpenLinks ? INTRO_SITE_URL : undefined}
          />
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
        题舟 v{APP_VERSION} · 本地优先 · 数据始终在你自己手里
      </p>
    </div>
  )
}
