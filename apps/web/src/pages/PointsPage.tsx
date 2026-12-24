import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, Coins, Sparkles, TrendingUp } from 'lucide-react'
import type { PointsDto } from '@rewards-console/contracts'
import { Sparkline, TrendChart } from '../components/Charts'
import { Avatar } from '../components/status'
import { useToast } from '../components/Toast'
import {
  EmptyState,
  ErrorState,
  LoadingBlock,
  PageHeader,
} from '../components/ui'
import { api, getErrorMessage } from '../lib/api'
import { cn } from '../lib/cn'
import { formatDateTime, formatNumber, formatRelative } from '../lib/format'
import { useI18n } from '../i18n'

const RANGES = [7, 30, 90] as const
type Range = (typeof RANGES)[number]

export function PointsPage() {
  const { t } = useI18n()
  const [days, setDays] = useState<Range>(30)
  const pointsQuery = useQuery({
    queryKey: ['points', days],
    queryFn: () => api.get<PointsDto>(`/api/points?days=${days}`),
  })
  const points = pointsQuery.data

  const header = (
    <PageHeader
      eyebrow={t('积分')}
      title={t('积分的来路，一目了然')}
      description={t('积分快照在每轮运行结束后记录。这里能看出每个账号的走势与最近变化。')}
    />
  )

  if (pointsQuery.isLoading && !points) {
    return (
      <div className="page-stack">
        {header}
        <div className="card">
          <LoadingBlock lines={6} />
        </div>
      </div>
    )
  }

  if (pointsQuery.isError) {
    return (
      <div className="page-stack">
        {header}
        <ErrorState message={getErrorMessage(pointsQuery.error)} onRetry={() => void pointsQuery.refetch()} />
      </div>
    )
  }

  if (!points || points.accounts.length === 0) {
    return (
      <div className="page-stack">
        {header}
        <div className="card">
          <EmptyState
            icon={<Coins size={26} aria-hidden="true" />}
            title={t('还没有积分可以展示')}
            description={t('添加账号并运行一轮任务后，这里会出现积分走势与每次运行后的积分快照。')}
            action={
              <Link to="/accounts" className="btn btn-primary btn-md">
                {t('去添加账号')}
              </Link>
            }
          />
        </div>
      </div>
    )
  }

  const series = points.series
  const delta = series.length > 1 ? series[series.length - 1]!.total - series[0]!.total : 0
  const dailyAverage = series.length > 1 ? Math.round(delta / (series.length - 1)) : 0
  const latestUpdate = points.accounts.reduce<string | null>((latest, account) => {
    if (!account.pointsUpdatedAt) return latest
    if (!latest) return account.pointsUpdatedAt
    return account.pointsUpdatedAt > latest ? account.pointsUpdatedAt : latest
  }, null)

  return (
    <div className="page-stack">
      {header}

      <div className="stat-grid stat-grid-points">
        <article className="stat-card stat-card-points">
          <div className="stat-top">
            <span className="stat-label">{t('可用积分')}</span>
            <span className="stat-icon">
              <Coins size={18} aria-hidden="true" />
            </span>
          </div>
          <div className="stat-value">{formatNumber(points.totalAvailable)}</div>
          <div className="stat-foot">
            {t('{count} 个账号', { count: points.accounts.length })} ·{' '}
            {t('最近更新 {time}', { time: latestUpdate ? formatRelative(latestUpdate) : '—' })}
          </div>
          <div className="stat-chart">
            <Sparkline values={series.map((point) => point.total)} tone="lime" />
          </div>
        </article>
        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">{t('累计获得')}</span>
            <span className="stat-icon stat-icon-soft">
              <Sparkles size={18} aria-hidden="true" />
            </span>
          </div>
          <div className="stat-value">{formatNumber(points.totalLifetime)}</div>
          <div className="stat-foot">{t('来自账号的累计积分字段')}</div>
        </article>
        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">{t('{days} 天增长', { days })}</span>
            <span className="stat-icon stat-icon-soft">
              <TrendingUp size={18} aria-hidden="true" />
            </span>
          </div>
          <div className={cn('stat-value', 'stat-value-delta', delta < 0 && 'is-negative')}>
            {delta >= 0 ? '+' : ''}{formatNumber(delta)}
          </div>
          <div className="stat-foot">{t('从趋势首日到最新一条快照')}</div>
        </article>
        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-label">{t('日均增长')}</span>
            <span className="stat-icon stat-icon-soft">
              <CalendarDays size={18} aria-hidden="true" />
            </span>
          </div>
          <div className="stat-value">{series.length > 1 ? `${dailyAverage >= 0 ? '+' : ''}${formatNumber(dailyAverage)}` : '—'}</div>
          <div className="stat-foot">{t('按选定区间近似估算')}</div>
        </article>
      </div>

      <section className="card points-chart-card">
        <div className="card-head">
          <div>
            <h2>{t('总积分走势')}</h2>
            <p>{t('按天汇总所有账号的可用积分；没有快照的日期会沿用最近一次读数。')}</p>
          </div>
          <div className="range-switch" role="group" aria-label={t('积分时间范围')}>
            {RANGES.map((range) => (
              <button
                key={range}
                type="button"
                className={cn('range-button', days === range && 'is-active')}
                aria-pressed={days === range}
                onClick={() => setDays(range)}
              >
                {t('{days} 天', { days: range })}
              </button>
            ))}
          </div>
        </div>
        {pointsQuery.isFetching ? (
          <div className="chart-refetch-note" aria-live="polite">
            {t('正在更新 {days} 天数据…', { days })}
          </div>
        ) : null}
        <TrendChart data={series} />
        {series.length > 0 ? (
          <div className="chart-summary-line">
            <span>
              {t('区间最低')} <strong>{formatNumber(Math.min(...series.map((point) => point.total)))}</strong>
            </span>
            <span>
              {t('区间最高')} <strong>{formatNumber(Math.max(...series.map((point) => point.total)))}</strong>
            </span>
            <span>
              {t('最新读数')} <strong>{formatNumber(series[series.length - 1]!.total)}</strong>
            </span>
          </div>
        ) : (
          <p className="muted-empty">{t('还没有积分快照。运行一轮任务后，走势会从这里开始。')}</p>
        )}
      </section>

      <section>
        <div className="section-heading">
          <div>
            <h2>{t('各账号积分')}</h2>
            <p>{t('每个账号独立累计，点击账号可以看到任务设置与运行记录。')}</p>
          </div>
        </div>
        <div className="point-account-grid">
          {points.accounts.map((account) => (
            <article className="card point-account-card" key={account.accountId}>
              <div className="point-account-head">
                <Avatar name={account.name} size="md" />
                <div>
                  <Link to={`/accounts/${account.accountId}`} className="account-name-link">
                    {account.name}
                  </Link>
                  <small>
                    {t('更新于 {time}', {
                      time: account.pointsUpdatedAt
                        ? formatRelative(account.pointsUpdatedAt)
                        : t('还没有快照'),
                    })}
                  </small>
                </div>
                <span className={cn('point-delta', account.delta < 0 && 'is-negative')}>
                  {account.delta >= 0 ? '+' : ''}{formatNumber(account.delta)}
                </span>
              </div>
              <div className="point-account-value">
                <strong>{formatNumber(account.points)}</strong>
                <span>{t('可用积分')}</span>
              </div>
              <div className="point-account-spark">
                <Sparkline values={account.sparkline.map((point) => point.points)} tone="green" />
              </div>
              <div className="point-account-foot">
                <span>{t('近 {days} 天变化', { days })}</span>
                <span>{t('累计 {points}', { points: formatNumber(account.lifetimePoints) })}</span>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="card snapshots-card">
        <div className="card-head">
          <div>
            <h2>{t('最近积分快照')}</h2>
            <p>{t('每轮已结束的运行会记录一条积分快照。')}</p>
          </div>
          <span className="muted-text">
            {t('最近 {count} 条', { count: points.recentSnapshots.length })}
          </span>
        </div>
        {points.recentSnapshots.length === 0 ? (
          <p className="muted-empty">{t('还没有积分快照。')}</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('时间')}</th>
                  <th>{t('账号')}</th>
                  <th>{t('可用积分')}</th>
                  <th>{t('累计积分')}</th>
                  <th>{t('来源')}</th>
                </tr>
              </thead>
              <tbody>
                {points.recentSnapshots.map((snapshot) => (
                  <tr key={snapshot.id}>
                    <td>{formatDateTime(snapshot.capturedAt, { seconds: true })}</td>
                    <td>{snapshot.accountName}</td>
                    <td className="num">{formatNumber(snapshot.available)}</td>
                    <td className="num">{formatNumber(snapshot.lifetime)}</td>
                    <td>
                      <span className="snapshot-source">
                        {snapshot.source === 'seed'
                          ? t('历史数据')
                          : snapshot.source === 'run'
                            ? t('运行后记录')
                            : snapshot.source}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
