import { ChevronRight, Info, Settings as SettingsIcon, Trophy } from 'lucide-react'
import { formatStudyDuration, loadStudySeconds } from '../lib/study'
import type { Bank } from '../types'

interface Props {
  banks: Bank[]
  onOpenSettings: () => void
  onOpenAbout: () => void
}

const TIERS = [
  { at: 0, title: '等待启航' },
  { at: 1, title: '初出茅庐' },
  { at: 50, title: '小试牛刀' },
  { at: 200, title: '刷题达人' },
  { at: 500, title: '题海领航' },
  { at: 1000, title: '题海宗师' },
]

/** 「我的」：顶部刷题成就，下面依次是设置、关于两个入口 */
export function MePage({ banks, onOpenSettings, onOpenAbout }: Props) {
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

  return (
    <div className="page about-page me-page">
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

      <div className="me-entries">
        <button className="card me-entry" onClick={onOpenSettings}>
          <span className="me-entry-icon">
            <SettingsIcon size={20} />
          </span>
          <span className="me-entry-body">
            <strong>设置</strong>
            <span className="muted small">外观、答题偏好、数据备份</span>
          </span>
          <ChevronRight className="me-entry-arrow" size={18} aria-hidden="true" />
        </button>
        <button className="card me-entry" onClick={onOpenAbout}>
          <span className="me-entry-icon">
            <Info size={20} />
          </span>
          <span className="me-entry-body">
            <strong>关于</strong>
            <span className="muted small">版本、开源与作品信息</span>
          </span>
          <ChevronRight className="me-entry-arrow" size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
