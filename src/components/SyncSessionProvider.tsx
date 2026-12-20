import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { AnswerRecord, Bank, Folder, PracticeProgress, PracticeRecord } from '../types'
import { lanSupported } from '../lib/lan'
import { SyncSession, type SyncApplyResult, type SyncSessionState } from '../lib/syncLan'
import { Modal } from './Modal'
import { useToast } from './Toast'

interface ProviderProps {
  enabled: boolean
  onEnabledChange: (value: boolean) => void
  banks: Bank[]
  folders: Folder[]
  progress: Record<string, PracticeProgress>
  history: AnswerRecord[]
  records: PracticeRecord[]
  onApply: (result: SyncApplyResult) => void
  children: ReactNode
}

export interface SyncSessionValue extends SyncSessionState {
  enabled: boolean
  lanReady: boolean
  setEnabled: (value: boolean) => void
  importBanks: (bankIds: string[], includeHistory?: boolean, folderId?: string | null) => void
  disconnect: () => void
  scanPair: (text: string) => Promise<void>
  connectByIp: (text: string) => Promise<void>
  approveWebRequest: () => void
  rejectWebRequest: () => void
  restart: () => void
  clearError: () => void
}

const SyncCtx = createContext<SyncSessionValue | null>(null)

export function useSyncSession(): SyncSessionValue {
  const value = useContext(SyncCtx)
  if (!value) throw new Error('useSyncSession 必须在 SyncSessionProvider 内使用')
  return value
}

export function SyncSessionProvider({
  enabled,
  onEnabledChange,
  banks,
  folders,
  progress,
  history,
  records,
  onApply,
  children,
}: ProviderProps) {
  const toast = useToast()
  const engineRef = useRef<SyncSession | null>(null)
  if (!engineRef.current) engineRef.current = new SyncSession()
  const engine = engineRef.current
  const [state, setState] = useState<SyncSessionState>(() => engine.getState())

  useEffect(() => engine.subscribe(setState), [engine])
  useEffect(
    () =>
      engine.setHandlers({
        onApply,
        toast,
        onAutoDisabled: () => onEnabledChange(false),
      }),
    [engine, onApply, toast, onEnabledChange],
  )
  useEffect(() => {
    engine.setData({ banks, folders, progress, history, records })
  }, [engine, banks, folders, progress, history, records])
  useEffect(() => engine.setEnabled(enabled), [engine, enabled])
  useEffect(() => () => engine.dispose(), [engine])

  // 原生壳（桌面主进程 / 鸿蒙 AgentServer）把网页端发来的 /api/sync/* 请求转到这里
  useEffect(() => {
    const handler = (raw: string) => {
      try {
        return engine.handleHttpRequest(raw)
      } catch {
        return JSON.stringify({ ok: false, error: '处理失败' })
      }
    }
    window.__tizhouSyncHttp = handler
    return () => {
      if (window.__tizhouSyncHttp === handler) window.__tizhouSyncHttp = undefined
    }
  }, [engine])

  // 桌面端用计算机名做设备名，方便在附近设备列表里区分两台电脑
  useEffect(() => {
    const desktop = window.tizhouDesktop
    if (!desktop?.hostname) return
    let alive = true
    desktop
      .hostname()
      .then((name) => {
        if (alive && name) engine.setName(name)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [engine])

  const value: SyncSessionValue = {
    ...state,
    enabled,
    lanReady: lanSupported(),
    setEnabled: onEnabledChange,
    importBanks: (ids, includeHistory, folderId) => engine.importBanks(ids, includeHistory, folderId),
    disconnect: () => engine.disconnect(),
    scanPair: (text) => engine.scanPair(text),
    connectByIp: (text) => engine.connectByIp(text),
    approveWebRequest: () => engine.approveWebRequest(),
    rejectWebRequest: () => engine.rejectWebRequest(),
    restart: () => engine.restart(),
    clearError: () => engine.clearError(),
  }

  return (
    <SyncCtx.Provider value={value}>
      {children}

      <Modal
        open={state.webRequest?.status === 'pending'}
        title="连接请求"
        onClose={() => engine.rejectWebRequest()}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => engine.rejectWebRequest()}>
              拒绝
            </button>
            <button className="btn btn-primary" onClick={() => engine.approveWebRequest()}>
              允许
            </button>
          </>
        }
      >
        {state.webRequest && (
          <div className="sync-pair-ask">
            <p>
              <strong>{state.webRequest.from}</strong> 请求与本机同步。
            </p>
            <p className="muted small">允许后对方会直接连上本机；不想连接可以点「拒绝」。</p>
          </div>
        )}
      </Modal>

    </SyncCtx.Provider>
  )
}
