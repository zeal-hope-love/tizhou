import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trophy,
} from 'lucide-react'
import appIcon from '../assets/app-icon.png'
import type { Bank } from '../types'
import {
  APP_SITE_URL,
  APP_VERSION,
  PLATFORM_LABEL,
  PRIVACY_URL,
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
const INTRO_SITE_URL = 'https://37pfcv8y1ujb9loz0en.traesite.cn'

const formatTime = (at: number) =>
  new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })

export function AboutPage({ banks, onBack, onShowIntro }: Props) {
  const platform = detectPlatform()
  const canCheckUpdate = supportsUpdateCheck(platform)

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
        <div className="achievement-main">
          <div className="achievement-total">
            <strong>{totalAnswered}</strong>
            <span>次累计答题</span>
          </div>
          <div className="achievement-grid">
            <div>
              <strong>{practiced}</strong>
              <span>道题练过</span>
            </div>
            <div>
              <strong>{totalCorrect}</strong>
              <span>次答对</span>
            </div>
            <div>
              <strong>{accuracy}%</strong>
              <span>正确率</span>
            </div>
            <div>
              <strong className={wrongCount ? 'text-err' : ''}>{wrongCount}</strong>
              <span>道错题</span>
            </div>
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

      {canCheckUpdate ? (
        <section className="card settings-card about-update">
          <div className="settings-head">
            <h2>
              <RefreshCw size={18} /> 版本更新
            </h2>
            <p className="muted small">
              从发布站点获取最新{platform === 'desktop' ? '桌面版' : '鸿蒙版'}信息，不影响本机题库与练习记录。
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
      ) : (
        <section className="card settings-card">
          <div className="settings-head">
            <h2>
              <RefreshCw size={18} /> 版本更新
            </h2>
            <p className="muted small">
              网页版始终自动使用最新版本，打开页面即已更新，无需手动检查。
            </p>
          </div>
          <p className="muted small">
            桌面版与鸿蒙版可在各自的「关于」页检查新版本。
          </p>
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
            <Sparkles size={18} /> 更多
          </h2>
          <p className="muted small">
            网页版、桌面版与鸿蒙版共用同一套本地数据格式，可通过备份包同步。
          </p>
        </div>
        <div className="about-links">
          <a
            className="btn btn-ghost btn-sm"
            href={APP_SITE_URL}
            target="_blank"
            rel="noreferrer"
            onClick={(event) => openExternal(event, APP_SITE_URL)}
          >
            <ExternalLink size={15} /> 访问网页版
          </a>
          <a
            className="btn btn-ghost btn-sm"
            href={INTRO_SITE_URL}
            target="_blank"
            rel="noreferrer"
            onClick={(event) => openExternal(event, INTRO_SITE_URL)}
          >
            <ExternalLink size={15} /> 作品介绍页
          </a>
          <a
            className="btn btn-ghost btn-sm"
            href={PRIVACY_URL}
            target="_blank"
            rel="noreferrer"
            onClick={(event) => openExternal(event, PRIVACY_URL)}
          >
            <ShieldCheck size={15} /> 隐私政策
          </a>
          <a
            className="btn btn-ghost btn-sm"
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            onClick={(event) => openExternal(event, REPO_URL)}
          >
            <ExternalLink size={15} /> GitHub 源码
          </a>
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
