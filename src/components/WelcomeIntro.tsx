import { useRef, useState } from 'react'
import { ArrowDownToLine, BookOpen, Sparkles, X } from 'lucide-react'

interface Props {
  open: boolean
  onClose: () => void
}

export function WelcomeIntro({ open, onClose }: Props) {
  const startY = useRef<number | null>(null)
  const [dragY, setDragY] = useState(0)

  if (!open) return null

  const finishSwipe = () => {
    if (Math.abs(dragY) > 90) {
      onClose()
    } else {
      setDragY(0)
    }
    startY.current = null
  }

  return (
    <div className="intro-backdrop">
      <div
        className="intro-card"
        style={{
          transform: dragY ? `translateY(${dragY}px)` : undefined,
          transition: dragY ? 'none' : 'transform 0.2s ease',
        }}
        onTouchStart={(e) => {
          startY.current = e.touches[0].clientY
        }}
        onTouchMove={(e) => {
          if (startY.current === null) return
          setDragY(e.touches[0].clientY - startY.current)
        }}
        onTouchEnd={finishSwipe}
      >
        <button className="icon-btn intro-close" onClick={onClose} aria-label="关闭介绍">
          <X size={20} />
        </button>

        <div className="intro-logo">⛵</div>
        <p className="intro-kicker">TRAE AI 创造力大赛 · 学习科研赛道</p>
        <h1>题舟</h1>
        <p className="intro-sub">
          学海无涯，题舟作渡。上传你的题库，AI 补全缺失答案，用三种模式高效复习。
        </p>

        <ul className="intro-features">
          <li>
            <span className="intro-feature-icon">
              <ArrowDownToLine size={18} />
            </span>
            <div>
              <strong>导入题库</strong>
              <p>支持 Excel / Word / PDF / CSV，一次导入长期使用</p>
            </div>
          </li>
          <li>
            <span className="intro-feature-icon">
              <Sparkles size={18} />
            </span>
            <div>
              <strong>AI 补全答案</strong>
              <p>没有答案的题目自动补全，并标注仅供参考</p>
            </div>
          </li>
          <li>
            <span className="intro-feature-icon">
              <BookOpen size={18} />
            </span>
            <div>
              <strong>三种复习模式</strong>
              <p>答题练习、背题、模拟考试，记录自动保存</p>
            </div>
          </li>
        </ul>

        <p className="intro-note">
          题库和做题记录默认只保存在本机，可随时导出备份，也可以在手机 / 电脑之间合并同步。
        </p>

        <button className="btn btn-primary btn-block intro-start" onClick={onClose}>
          开始使用
        </button>
        <p className="intro-hint">上滑、下滑或点击右上角关闭</p>
      </div>
    </div>
  )
}
