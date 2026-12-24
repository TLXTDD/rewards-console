import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { History, Play } from 'lucide-react'
import type { AccountDto, RunDto, RunStatus } from '@rewards-console/contracts'
import { RunList } from '../components/RunList'
import { useRunDialog } from '../components/RunDialog'
import { Button, EmptyState, ErrorState, LoadingBlock, PageHeader, Select } from '../components/ui'
import { api, getErrorMessage } from '../lib/api'
import { cn } from '../lib/cn'
import { useI18n } from '../i18n'

type FilterKey = 'all' | 'active' | 'needs_human' | 'failed' | 'done' | 'cancelled'

const filters: { key: FilterKey; label: string; match: (status: RunStatus) => boolean }[] = [
  { key: 'all', label: '全部', match: () => true },
  { key: 'active', label: '进行中', match: (status) => status === 'queued' || status === 'running' },
  { key: 'needs_human', label: '需处理', match: (status) => status === 'needs_human' },
  { key: 'failed', label: '失败', match: (status) => status === 'failed' || status === 'interrupted' },
  { key: 'done', label: '已完成', match: (status) => status === 'succeeded' || status === 'partial' },
  { key: 'cancelled', label: '已取消', match: (status) => status === 'cancelled' },
]

export function RunsPage() {
  const { t } = useI18n()
  const { openRun } = useRunDialog()
  const [filter, setFilter] = useState<FilterKey>('all')
  const [accountFilter, setAccountFilter] = useState('all')

  const runsQuery = useQuery({
    queryKey: ['runs'],
    queryFn: () => api.get<RunDto[]>('/api/runs?limit=150'),
    refetchInterval: 4_000,
  })
  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountDto[]>('/api/accounts'),
  })

  const allRuns = runsQuery.data ?? []
  const accounts = accountsQuery.data ?? []

  const accountScoped = useMemo(
    () => (accountFilter === 'all' ? allRuns : allRuns.filter((run) => run.accountId === accountFilter)),
    [allRuns, accountFilter],
  )

  const filtered = useMemo(() => {
    const selected = filters.find((item) => item.key === filter)
    return selected ? accountScoped.filter((run) => selected.match(run.status)) : accountScoped
  }, [accountScoped, filter])

  const countFor = (key: FilterKey) => {
    const selected = filters.find((item) => item.key === key)
    return selected ? accountScoped.filter((run) => selected.match(run.status)).length : 0
  }

  const hasActiveFilter = filter !== 'all' || accountFilter !== 'all'

  const header = (
    <PageHeader
      eyebrow={t('运行记录')}
      title={t('每一次运行，都有迹可循')}
      description={t(
        '查看每个账号的步骤、日志、耗时与结果。进行中的运行会自动刷新，点开后可以看实时日志。',
      )}
      actions={
        <Button variant="primary" icon={<Play size={15} aria-hidden="true" />} onClick={() => openRun()}>
          {t('立即运行')}
        </Button>
      }
    />
  )

  if (runsQuery.isLoading) {
    return (
      <div className="page-stack">
        {header}
        <div className="card">
          <LoadingBlock lines={6} />
        </div>
      </div>
    )
  }

  if (runsQuery.isError) {
    return (
      <div className="page-stack">
        {header}
        <ErrorState message={getErrorMessage(runsQuery.error)} onRetry={() => void runsQuery.refetch()} />
      </div>
    )
  }

  return (
    <div className="page-stack">
      {header}

      {allRuns.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<History size={26} aria-hidden="true" />}
            title={t('还没有运行记录')}
            description={t('连接账号后点「立即运行」，这里会显示每一步的执行结果、日志和耗时。')}
            action={
              <Button variant="primary" icon={<Play size={15} aria-hidden="true" />} onClick={() => openRun()}>
                {t('立即运行')}
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <div className="runs-toolbar">
            <div className="filter-chips" role="group" aria-label={t('按运行状态筛选')}>
              {filters.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={cn('filter-chip', filter === item.key && 'is-active')}
                  aria-pressed={filter === item.key}
                  onClick={() => setFilter(item.key)}
                >
                  {t(item.label)}
                  <span>{countFor(item.key)}</span>
                </button>
              ))}
            </div>
            <div className="runs-account-filter">
              <label className="sr-only" htmlFor="runs-account-filter">
                {t('按账号筛选')}
              </label>
              <Select
                id="runs-account-filter"
                value={accountFilter}
                onChange={(event) => setAccountFilter(event.target.value)}
                className="filter-select"
              >
                <option value="all">{t('全部账号')}</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="card runs-card">
            {filtered.length === 0 ? (
              <div className="table-empty">
                <p>{t('没有匹配当前筛选条件的运行。')}</p>
                {hasActiveFilter ? (
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => {
                      setFilter('all')
                      setAccountFilter('all')
                    }}
                  >
                    {t('清除筛选条件')}
                  </button>
                ) : null}
              </div>
            ) : (
              <RunList runs={filtered} />
            )}
          </div>
          <p className="page-note">
            {t(
              '运行按创建时间从新到旧排列。取消、重试与实时日志都在运行详情页；同一账号同一时间只会有一轮任务在排队或运行。',
            )}
          </p>
        </>
      )}
    </div>
  )
}
