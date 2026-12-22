import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Coins,
  Plus,
  Sparkles,
  Target,
} from 'lucide-react'
import type { OverviewDto, PointsDto, SettingsDto } from '@rewards-console/contracts'
import { AccountDialog } from '../components/AccountDialog'
import { Sparkline, TrendChart } from '../components/Charts'
import { RunList } from '../components/RunList'
import { useToast } from '../components/Toast'
import {
  Avatar,
  RunStatusBadge,
  SessionBadge,
} from '../components/status'
import {
  Button,
  ErrorState,
  LoadingBlock,
  PageHeader,
  Pill,
} from '../components/ui'
import { api, getErrorMessage } from '../lib/api'
import { cn } from '../lib/cn'
import { formatDateTime, formatNumber, formatRelative, percentage } from '../lib/format'

function greeting(): string {
  const hour = new Date().getHours()
  if (hour < 6) return '夜深了'
  if (hour < 12) return '早上好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

export function OverviewPage() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [addOpen, setAddOpen] = useState(false)
  const [seedBusy, setSeedBusy] = useState(false)

  const overviewQuery = useQuery({
    queryKey: ['overview'],
    queryFn: () => api.get<OverviewDto>('/api/overview'),
    refetchInterval: 6_000,
  })
  const pointsQuery = useQuery({
    queryKey: ['points', 30],
    queryFn: () => api.get<PointsDto>('/api/points?days=30'),
    refetchInterval: 20_000,
  })
  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<SettingsDto>('/api/settings'),
  })

  const username = settingsQuery.data?.user.username ?? '管理员'
  const settings = settingsQuery.data

  const header = (
    <PageHeader
      eyebrow="今日工作台"
      title={`${greeting()}，${username}`}
      description="这里是今天的账号进度和需要你留意的事项。"
    />
  )

  if (overviewQuery.isLoading) {
    return (
      <div className="page-stack">
        {header}
        <div className="card">
          <LoadingBlock lines={5} />
        </div>
      </div>
    )
  }

  if (overviewQuery.isError) {
    return (
      <div className="page-stack">
        {header}
        <ErrorState message={getErrorMessage(overviewQuery.error)} onRetry={() => void overviewQuery.refetch()} />
      </div>
    )
  }

  const overview = overviewQuery.data
  if (!overview) return null

  async function handleSeed() {
    if (seedBusy) return
    setSeedBusy(true)
    try {
      await api.post('/api/demo/seed')
      await queryClient.invalidateQueries()
      toast.push('演示数据已载入，可以开始体验了', 'success')
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setSeedBusy(false)
    }
  }

  if (overview.accountCount === 0) {
    const canSeed = Boolean(settings?.demoSeedAvailable) && settings?.mode === 'demo'
    return (
      <div className="page-stack">
        {header}
        <section className="card empty-hero">
          <div className="empty-hero-copy">
            <span className="eyebrow">从第一个账号开始</span>
            <h2>把每天的 Rewards 任务，交给一个清晰的面板。</h2>
            <p>
              添加账号，连接会话，然后运行一次。后续每次运行都有步骤、日志和积分快照可查；需要你出面时，它会停下来提醒你。
            </p>
            <div className="empty-hero-actions">
              <Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setAddOpen(true)}>
                添加第一个账号
              </Button>
              {canSeed ? (
                <Button
                  variant="secondary"
                  icon={<Sparkles size={16} aria-hidden="true" />}
                  loading={seedBusy}
                  onClick={() => void handleSeed()}
                >
                  载入演示数据
                </Button>
              ) : null}
            </div>
            <ol className="empty-steps">
              <li>
                <span>1</span> 添加账号
              </li>
              <li>
                <span>2</span> 连接会话
              </li>
              <li>
                <span>3</span> 立即运行
              </li>
            </ol>
            <p className="empty-hint">
              演示模式不会访问 Microsoft，所有任务与积分都在本地模拟。你可以随时在设置里切换模式。
            </p>
          </div>
          <div className="empty-hero-art" aria-hidden="true">
            <div className="hero-orbit hero-orbit-one" />
            <div className="hero-orbit hero-orbit-two" />
            <div className="hero-coin hero-coin-one">
              <Coins size={32} />
            </div>
            <div className="hero-coin hero-coin-two">
              <CheckCircle2 size={26} />
            </div>
            <div className="hero-card-mini">
              <span>今日进度</span>
              <strong>3 / 3</strong>
              <div className="hero-mini-bars">
                <i />
                <i />
                <i />
              </div>
              <small>一切都在掌握中</small>
            </div>
          </div>
        </section>
        <AccountDialog
          open={addOpen}
          onClose={() => setAddOpen(false)}
          defaultTimezone={settings?.timezone ?? 'Asia/Shanghai'}
        />
      </div>
    )
  }

  const points = pointsQuery.data
  const series = points?.series ?? []
  const pointsDelta = series.length > 1 ? series[series.length - 1]!.total - series[0]!.total : null
  const todayTotal = overview.today.runCount

  return (
    <div className="page-stack">
      {header}

      <section className="stat-grid" aria-label="关键指标">
        <article className="stat-card stat-card-points">
          <div className="stat-top">
            <span className="stat-label">可用积分</span>
            <span className="stat-icon">
              <Coins size={18} aria-hidden="true" />
            </span>
          </div>
          <div className="stat-value">{formatNumber(overview.totalPoints)}</div>
          <div className="stat-foot">
            累计 {formatNumber(overview.totalLifetimePoints)}
            {pointsDelta !== null ? (
              <span className={cn('stat-delta', pointsDelta < 0 && 'is-negative')}>
                {' '}· 近 30 天 {pointsDelta >= 0 ? '+' : ''}{formatNumber(pointsDelta)}
              </span>
            ) : null}
          </div>
          <div className="stat-chart">
            <Sparkline values={series.map((point) => point.total)} tone="lime" />
          </div>
        </article>

        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">今日运行</span>
            <span className="stat-icon stat-icon-soft">
              <Activity size={18} aria-hidden="true" />
            </span>
          </div>
          <div className="stat-value">{todayTotal}</div>
          {todayTotal > 0 ? (
            <div className="stat-foot stat-breakdown">
              <span className="text-success">成功 {overview.today.succeeded}</span>
              {overview.today.partial > 0 ? <span>部分 {overview.today.partial}</span> : null}
              {overview.today.failed > 0 ? <span className="text-danger">失败 {overview.today.failed}</span> : null}
              {overview.today.needsHuman > 0 ? <span className="text-warning">待处理 {overview.today.needsHuman}</span> : null}
            </div>
          ) : (
            <div className="stat-foot">今天还没有运行记录</div>
          )}
        </article>

        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">7 天成功率</span>
            <span className="stat-icon stat-icon-soft">
              <Target size={18} aria-hidden="true" />
            </span>
          </div>
          <div className="stat-value">{percentage(overview.successRate7d)}</div>
          <div className="stat-meter" aria-hidden="true">
            <span style={{ width: `${Math.max(3, overview.successRate7d)}%` }} />
          </div>
          <div className="stat-foot">最近 7 天已结束的运行</div>
        </article>

        <article className={cn('stat-card', overview.attention.length > 0 && 'stat-card-attention')}>
          <div className="stat-top">
            <span className="stat-label">需要处理</span>
            <span className={cn('stat-icon stat-icon-soft', overview.attention.length > 0 && 'stat-icon-warn')}>
              <AlertTriangle size={18} aria-hidden="true" />
            </span>
          </div>
          <div className="stat-value">{overview.attention.length}</div>
          <div className="stat-foot">
            {overview.attention.length > 0
              ? `${overview.needsHumanCount > 0 ? `${overview.needsHumanCount} 个待人工处理` : '点击下方查看'} · ${overview.connectedCount}/${overview.accountCount} 已连接`
              : '全部账号都连接好了'}
          </div>
        </article>
      </section>

      <div className="overview-main">
        <div className="overview-primary">
          <section className="card today-card">
            <div className="card-head">
              <div>
                <h2>今日账号进度</h2>
                <p>按账号查看今天完成了哪些任务</p>
              </div>
              <Link to="/accounts" className="text-link">
                管理账号 <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
            <div className="today-list">
              {overview.todayByAccount.map((account) => {
                const total = account.enabledTaskCount
                const done = Math.min(account.completedTaskIds.length, total)
                const connected = account.sessionState === 'connected'
                return (
                  <Link to={`/accounts/${account.accountId}`} className="today-row" key={account.accountId}>
                    <Avatar name={account.name} size="md" />
                    <div className="today-row-main">
                      <div className="today-row-title">
                        <strong>{account.name}</strong>
                        <span>{account.email}</span>
                      </div>
                      <div className="today-progress">
                        <div className="progress" aria-hidden="true">
                          <span style={{ width: `${total > 0 ? Math.round((done / total) * 100) : 0}%` }} />
                        </div>
                        <span className="today-progress-text">
                          {total > 0 ? `${done} / ${total} 项已完成` : '还没有启用任务'}
                        </span>
                      </div>
                    </div>
                    <div className="today-row-side">
                      {!account.enabled ? (
                        <Pill tone="muted">已停用</Pill>
                      ) : !connected ? (
                        <SessionBadge state={account.sessionState} />
                      ) : account.lastRun ? (
                        <RunStatusBadge status={account.lastRun.status} />
                      ) : (
                        <Pill tone="muted">今日未运行</Pill>
                      )}
                      <small>
                        {!account.enabled
                          ? '不参与调度'
                          : !connected
                            ? '点击账号去处理'
                            : account.lastRun?.finishedAt
                              ? formatRelative(account.lastRun.finishedAt)
                              : account.lastRun
                                ? '正在运行'
                                : '点击查看详情'}
                      </small>
                    </div>
                    <ChevronRight size={16} className="today-row-chevron" aria-hidden="true" />
                  </Link>
                )
              })}
            </div>
          </section>

          <section className="card recent-card">
            <div className="card-head">
              <div>
                <h2>最近运行</h2>
                <p>每一步的结果都能点开查看</p>
              </div>
              <Link to="/runs" className="text-link">
                全部记录 <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
            {overview.recentRuns.length > 0 ? (
              <RunList runs={overview.recentRuns.slice(0, 5)} />
            ) : (
              <p className="muted-empty">还没有运行记录。点右上角的「立即运行」开始第一轮。</p>
            )}
          </section>
        </div>

        <div className="overview-side">
          <section className="card side-card attention-card">
            <div className="card-head">
              <div>
                <h2>需要留意</h2>
                <p>账号、会话与下一次自动运行</p>
              </div>
              {overview.attention.length > 0 ? <span className="count-tag">{overview.attention.length}</span> : null}
            </div>
            {overview.attention.length === 0 ? (
              <div className="calm-state">
                <span className="calm-icon">
                  <CheckCircle2 size={19} aria-hidden="true" />
                </span>
                <div>
                  <strong>账号都连接好了</strong>
                  <p>没有需要人工处理的会话，今天可以放心。</p>
                </div>
              </div>
            ) : (
              <div className="attention-list">
                {overview.attention.slice(0, 4).map((item) => (
                  <Link to={`/accounts/${item.accountId}`} className="attention-row" key={item.accountId}>
                    <Avatar name={item.name} size="sm" />
                    <div className="attention-copy">
                      <strong>{item.name}</strong>
                      <p>{item.sessionMessage || '需要重新连接账号'}</p>
                    </div>
                    <span className="attention-go">
                      去处理 <ArrowRight size={13} aria-hidden="true" />
                    </span>
                  </Link>
                ))}
              </div>
            )}
            <div className="side-divider" />
            <div className="next-run-block">
              <span className="side-label">
                <CalendarClock size={15} aria-hidden="true" /> 下次计划
              </span>
              {overview.nextSchedule ? (
                <>
                  <strong>{overview.nextSchedule.name}</strong>
                  <p>{overview.nextSchedule.nextRunAt ? formatDateTime(overview.nextSchedule.nextRunAt) : '未安排'}</p>
                  <Link to="/schedules" className="inline-link">
                    查看全部计划 <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                </>
              ) : (
                <>
                  <p className="muted-text">还没有启用的计划。</p>
                  <Link to="/schedules" className="inline-link">
                    去创建计划 <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                </>
              )}
            </div>
          </section>

          <section className="card side-card trend-side-card">
            <div className="card-head">
              <div>
                <h2>积分走势</h2>
                <p>近 30 天 · 运行后的积分快照</p>
              </div>
              <Link to="/points" className="text-link">
                详情 <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
            {pointsQuery.isLoading ? (
              <LoadingBlock lines={3} />
            ) : series.length > 0 ? (
              <TrendChart data={series} />
            ) : (
              <p className="muted-empty">运行一次账号后，这里会出现积分走势。</p>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
