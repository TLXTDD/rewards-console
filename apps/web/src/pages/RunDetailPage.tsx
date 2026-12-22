import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  ArrowDown,
  Check,
  Copy,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react'
import type {
  RunDetailDto,
  RunDto,
  RunStreamPayload,
  TaskCatalogItem,
} from '@rewards-console/contracts'
import { RunStatusBadge, StepStatusBadge, TriggerBadge } from '../components/status'
import { TaskVisual } from '../components/taskVisuals'
import { useToast } from '../components/Toast'
import {
  Button,
  Callout,
  ErrorState,
  LoadingBlock,
  Spinner,
} from '../components/ui'
import { api, getErrorMessage } from '../lib/api'
import { cn } from '../lib/cn'
import {
  durationBetween,
  formatDateTime,
  formatDuration,
  formatTime,
  isTerminalStatus,
  logLevelLabel,
  stepStatusLabels,
  triggerLabels,
} from '../lib/format'

type StreamState = 'connecting' | 'live' | 'reconnecting' | 'closed'

interface RunResultView {
  tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info'
  title: string
  description: string
  error?: string | null
  showAccountLink?: boolean
}

function describeRunResult(run: RunDto): RunResultView {
  switch (run.status) {
    case 'queued':
      return { tone: 'info', title: '排队中', description: '等待前面的运行结束，轮到这个账号时就会自动开始。' }
    case 'running':
      return { tone: 'info', title: '正在运行', description: '每一步的结果会实时出现在下面的时间线与日志里。' }
    case 'succeeded':
      return { tone: 'success', title: '已完成', description: run.summary ?? '这轮任务全部完成。' }
    case 'partial':
      return {
        tone: 'warning',
        title: '部分完成',
        description: run.summary ?? '这轮有任务成功，也有任务没有完成。',
      }
    case 'failed':
      return {
        tone: 'danger',
        title: '运行失败',
        description: run.summary ?? '这轮任务没有完成。',
        error: run.error,
      }
    case 'needs_human':
      return {
        tone: 'warning',
        title: '需要你处理后继续',
        description: run.needsHumanReason ?? run.summary ?? '账号需要人工处理后再继续。',
        error: run.error,
        showAccountLink: true,
      }
    case 'cancelled':
      return { tone: 'neutral', title: '运行已取消', description: run.summary ?? '这轮运行被取消了。' }
    case 'interrupted':
      return {
        tone: 'danger',
        title: '运行被中断',
        description: run.summary ?? '服务在运行过程中重启了。',
        error: run.error,
      }
    default:
      return { tone: 'neutral', title: run.status, description: run.summary ?? '' }
  }
}

function streamLabel(state: StreamState, terminal: boolean): string {
  if (terminal) return '日志已结束'
  if (state === 'live') return '实时连接'
  if (state === 'reconnecting') return '连接中断，正在重试'
  return '正在连接…'
}

export function RunDetailPage() {
  const { id: runId = '' } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const toast = useToast()
  const [streamState, setStreamState] = useState<StreamState>('connecting')
  const streamClosedRef = useRef(false)
  const logBoxRef = useRef<HTMLDivElement>(null)
  const [autoScroll, setAutoScroll] = useState(true)
  const [cancelBusy, setCancelBusy] = useState(false)
  const [retryBusy, setRetryBusy] = useState(false)

  const detailQuery = useQuery({
    queryKey: ['run', runId],
    queryFn: () => api.get<RunDetailDto>(`/api/runs/${runId}`),
    enabled: Boolean(runId),
    refetchInterval: (query) => {
      if (streamClosedRef.current) return false
      const data = query.state.data
      if (data && isTerminalStatus(data.run.status)) return false
      return 8_000
    },
  })
  const tasksQuery = useQuery({
    queryKey: ['tasks'],
    queryFn: () => api.get<{ tasks: TaskCatalogItem[] }>('/api/tasks').then((body) => body.tasks),
  })

  useEffect(() => {
    if (!runId) return
    streamClosedRef.current = false
    setStreamState('connecting')
    let disposed = false
    const source = new EventSource(`/api/runs/${runId}/stream`)

    const handlePayload = (event: MessageEvent<string>) => {
      if (disposed) return
      try {
        const payload = JSON.parse(event.data) as RunStreamPayload
        queryClient.setQueryData<RunDetailDto>(['run', runId], {
          run: payload.run,
          steps: payload.steps,
          logs: payload.logs,
        })
      } catch {
    // 忽略格式错误的事件帧；兜底查询仍然能拿到已持久化的事实。
      }
    }
    const handleSnapshot = (event: Event) => handlePayload(event as MessageEvent<string>)
    const handleDone = (event: Event) => {
      handlePayload(event as MessageEvent<string>)
      streamClosedRef.current = true
      setStreamState('closed')
      source.close()
    }

    source.addEventListener('snapshot', handleSnapshot)
    source.addEventListener('update', handleSnapshot)
    source.addEventListener('done', handleDone)
    source.onopen = () => {
      if (!disposed) setStreamState('live')
    }
    source.onerror = () => {
      if (disposed || streamClosedRef.current) return
      setStreamState('reconnecting')
    }

    return () => {
      disposed = true
      source.close()
    }
  }, [runId, queryClient])

  const detail = detailQuery.data
  const logs = detail?.logs ?? []
  const terminal = detail ? isTerminalStatus(detail.run.status) : false

  useEffect(() => {
    if (!autoScroll) return
    const box = logBoxRef.current
    if (box) box.scrollTop = box.scrollHeight
  }, [logs.length, autoScroll, terminal])

  useEffect(() => {
    if (terminal) {
      streamClosedRef.current = true
      setStreamState('closed')
    }
  }, [terminal])

  const taskMetaById = useMemo(
    () => new Map((tasksQuery.data ?? []).map((task) => [task.id, task])),
    [tasksQuery.data],
  )

  if (detailQuery.isLoading && !detail) {
    return (
      <div className="page-stack">
        <Link to="/runs" className="back-link">
          <ArrowLeft size={15} aria-hidden="true" /> 运行记录
        </Link>
        <div className="card">
          <LoadingBlock lines={6} />
        </div>
      </div>
    )
  }

  if (detailQuery.isError || !detail) {
    return (
      <div className="page-stack">
        <Link to="/runs" className="back-link">
          <ArrowLeft size={15} aria-hidden="true" /> 运行记录
        </Link>
        <ErrorState message={getErrorMessage(detailQuery.error)} onRetry={() => void detailQuery.refetch()} />
      </div>
    )
  }

  const run = detail.run
  const steps = detail.steps
  const result = describeRunResult(run)
  const isActive = run.status === 'queued' || run.status === 'running'
  const duration = durationBetween(run.startedAt, run.finishedAt)
  const completedSteps = steps.filter((step) => ['success', 'partial', 'skipped'].includes(step.status)).length

  async function handleCancel() {
    if (cancelBusy) return
    setCancelBusy(true)
    try {
      await api.post(`/api/runs/${runId}/cancel`)
      toast.push(run.status === 'queued' ? '已取消排队' : '已请求取消，正在停止当前任务…', 'info')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['run', runId] }),
        queryClient.invalidateQueries({ queryKey: ['runs'] }),
        queryClient.invalidateQueries({ queryKey: ['overview'] }),
      ])
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setCancelBusy(false)
    }
  }

  async function handleRetry() {
    if (retryBusy) return
    setRetryBusy(true)
    try {
      const newRun = await api.post<RunDto>(`/api/runs/${runId}/retry`)
      toast.push('已创建一次新的运行', 'success')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['runs'] }),
        queryClient.invalidateQueries({ queryKey: ['overview'] }),
      ])
      navigate(`/runs/${newRun.id}`)
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setRetryBusy(false)
    }
  }

  async function handleCopyLogs() {
    try {
      const text = logs
        .map((log) => `${formatTime(log.ts)} [${log.level}] ${log.message}`)
        .join('\n')
      await navigator.clipboard.writeText(text)
      toast.push('日志已复制到剪贴板', 'success')
    } catch {
      toast.push('复制失败，请检查浏览器剪贴板权限', 'error')
    }
  }

  const connectionClass = terminal
    ? 'stream-closed'
    : streamState === 'live'
      ? 'stream-live'
      : streamState === 'reconnecting'
        ? 'stream-retry'
        : 'stream-connecting'

  return (
    <div className="page-stack">
      <div className="detail-topline">
        <Link to="/runs" className="back-link">
          <ArrowLeft size={15} aria-hidden="true" /> 运行记录
        </Link>
        <span className="detail-id">ID · {run.id}</span>
      </div>

      <section className="card run-hero">
        <div className="run-hero-top">
          <div>
            <div className="run-hero-badges">
              <RunStatusBadge status={run.status} />
              <TriggerBadge trigger={run.trigger} />
              <span className="run-hero-id">#{run.id.slice(-6)}</span>
            </div>
            <h1>{run.accountName}的运行</h1>
            <p className="run-hero-sub">
              <Link to={`/accounts/${run.accountId}`} className="inline-link">
                {run.accountName}
              </Link>
              <span className="dot-sep" aria-hidden="true">·</span>
              <time dateTime={run.createdAt}>{formatDateTime(run.createdAt, { seconds: true })}</time>
              <span className="dot-sep" aria-hidden="true">·</span>
              <span>{triggerLabels[run.trigger] ?? run.trigger}</span>
            </p>
          </div>
          <div className="run-hero-actions">
            {isActive ? (
              <Button variant="danger" icon={<X size={15} aria-hidden="true" />} loading={cancelBusy} onClick={() => void handleCancel()}>
                {run.status === 'queued' ? '取消排队' : '取消运行'}
              </Button>
            ) : null}
            {terminal ? (
              <Button
                variant="secondary"
                icon={<RotateCcw size={15} aria-hidden="true" />}
                loading={retryBusy}
                onClick={() => void handleRetry()}
              >
                再次运行
              </Button>
            ) : null}
          </div>
        </div>

        <div className="run-facts">
          <div>
            <span>开始时间</span>
            <strong>{run.startedAt ? formatDateTime(run.startedAt, { seconds: true }) : '尚未开始'}</strong>
          </div>
          <div>
            <span>耗时</span>
            <strong>{duration}</strong>
          </div>
          <div>
            <span>任务</span>
            <strong className="run-facts-tasks">{run.taskNames.join(' · ') || '—'}</strong>
          </div>
        </div>
      </section>

      <Callout tone={result.tone} className="run-result-callout">
        <div className="run-result-copy">
          <div>
            <strong>
              {result.title}
              {run.status === 'running' ? <Spinner size={15} /> : null}
            </strong>
            <p>{result.description}</p>
            {result.error && result.error !== result.description ? <p className="run-result-error">{result.error}</p> : null}
          </div>
          {result.showAccountLink ? (
            <Link to={`/accounts/${run.accountId}`} className="btn btn-secondary btn-sm">
              去账号页处理 <ArrowRight size={14} aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </Callout>

      <div className="run-detail-grid">
        <section className="card steps-card">
          <div className="card-head">
            <div>
              <h2>步骤时间线</h2>
              <p>每个任务的开始、结束与结果</p>
            </div>
            <span className="muted-text">
              {completedSteps} / {steps.length} 步完成
            </span>
          </div>
          {steps.length === 0 ? (
            <p className="muted-empty">这次运行没有记录步骤。</p>
          ) : (
            <ol className="step-list">
              {steps.map((step, index) => {
                const meta = taskMetaById.get(step.taskId)
                const pointsEarned =
                  step.detail && typeof step.detail.pointsEarned === 'number' ? step.detail.pointsEarned : null
                return (
                  <li className={cn('step-item', `step-state-${step.status}`)} key={step.id}>
                    <div className="step-rail" aria-hidden="true">
                      <span className="step-number">{String(index + 1).padStart(2, '0')}</span>
                      {index < steps.length - 1 ? <span className="step-line" /> : null}
                    </div>
                    <div className="step-content">
                      <div className="step-head">
                        <div className="step-title">
                          <TaskVisual taskId={step.taskId} accent={meta?.accent ?? 'sage'} size="sm" />
                          <h3>{step.taskName}</h3>
                        </div>
                        <StepStatusBadge status={step.status} />
                      </div>
                      <p className="step-message">
                        {step.message || (step.status === 'queued' ? '等待开始' : stepStatusLabels[step.status])}
                      </p>
                      <div className="step-meta">
                        <span>{step.startedAt ? `${formatTime(step.startedAt, false)} 开始` : '尚未开始'}</span>
                        <span className="dot-sep" aria-hidden="true">·</span>
                        <span>{step.startedAt && step.finishedAt ? durationBetween(step.startedAt, step.finishedAt) : '—'}</span>
                        {pointsEarned && pointsEarned > 0 ? (
                          <span className="points-chip">
                            <Sparkles size={12} aria-hidden="true" /> +{pointsEarned} 积分
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </section>

        <section className="card logs-card">
          <div className="card-head logs-head">
            <div>
              <h2>运行日志</h2>
              <p>最后更新的日志在最下面</p>
            </div>
            <span className={cn('stream-state', connectionClass)}>
              <span className="stream-dot" aria-hidden="true" />
              {streamLabel(streamState, terminal)}
            </span>
          </div>
          <div className="logs-toolbar">
            <button
              type="button"
              className={cn('log-follow', autoScroll && 'is-on')}
              aria-pressed={autoScroll}
              onClick={() => setAutoScroll((value) => !value)}
            >
              <ArrowDown size={13} aria-hidden="true" />
              {autoScroll ? '自动滚动：开' : '自动滚动：关'}
            </button>
            <Button size="sm" variant="ghost" icon={<Copy size={14} aria-hidden="true" />} onClick={() => void handleCopyLogs()}>
              复制日志
            </Button>
          </div>
          <div
            className="log-terminal"
            ref={logBoxRef}
            onScroll={(event) => {
              const el = event.currentTarget
              const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24
              if (!nearBottom) setAutoScroll(false)
            }}
            tabIndex={0}
            aria-label="运行日志"
          >
            {logs.length === 0 ? (
              <div className="log-empty">
                {isActive ? (
                  <>
                    <Spinner size={18} /> 正在等待这一步的日志…
                  </>
                ) : (
                  '这次运行没有日志。'
                )}
              </div>
            ) : (
              logs.map((log) => (
                <div className={cn('log-line', `log-${log.level}`)} key={log.id}>
                  <span className="log-time">{formatTime(log.ts)}</span>
                  <span className="log-level">{logLevelLabel[log.level] ?? log.level}</span>
                  <span className="log-message">{log.message}</span>
                </div>
              ))
            )}
          </div>
          <div className="log-footer">
            <span>{logs.length} 行</span>
            <span>步骤与日志来自持久化的运行记录</span>
          </div>
        </section>
      </div>

      {terminal ? (
        <div className="run-retry-hint">
          <Check size={14} aria-hidden="true" />
          <span>再次运行会创建一条新的记录；同一账号同一天已成功的任务会自动跳过。</span>
        </div>
      ) : null}
    </div>
  )
}
