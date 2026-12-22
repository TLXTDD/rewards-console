import type { OverviewDto, OverviewTodayAccount, RunStatus } from '@rewards-console/contracts'
import type { Db } from '../db/database'
import { dateKeyInTimezone, nowIso, shiftDateKey } from '../lib/time'
import type { AccountsService } from './accounts'
import type { RunManager } from './runs'
import type { ScheduleService } from './scheduler'
import type { SettingsService } from './settings'

interface RunStatsRow {
  id: string
  account_id: string
  status: RunStatus
  created_at: string
  finished_at: string | null
}

export interface OverviewDeps {
  db: Db
  accounts: AccountsService
  settings: SettingsService
  schedules: ScheduleService
  runs: RunManager
}

export function buildOverview(deps: OverviewDeps): OverviewDto {
  const accounts = deps.accounts.listDtos()
  const { timezone } = deps.settings.get()
  const now = new Date()
  const todayKey = dateKeyInTimezone(now, timezone)
  const weekStartKey = shiftDateKey(todayKey, -6)

  const candidates = deps.db
    .prepare(
      `SELECT id, account_id, status, created_at, finished_at FROM runs
       WHERE created_at >= ? ORDER BY created_at ASC, rowid ASC`,
    )
    .all(new Date(now.getTime() - 9 * 24 * 60 * 60 * 1000).toISOString()) as RunStatsRow[]

  const todayRuns = candidates.filter((run) => dateKeyInTimezone(run.created_at, timezone) === todayKey)
  const countByStatus = (status: RunStatus) => todayRuns.filter((run) => run.status === status).length

  const weekFinished = candidates.filter((run) => {
    const key = dateKeyInTimezone(run.created_at, timezone)
    return key >= weekStartKey && key <= todayKey && ['succeeded', 'partial', 'failed', 'needs_human'].includes(run.status)
  })
  const weekSucceeded = weekFinished.filter((run) => run.status === 'succeeded').length
  const successRate7d = weekFinished.length > 0 ? Math.round((weekSucceeded / weekFinished.length) * 100) : 0

  const completions = deps.db
    .prepare("SELECT account_id, task_id FROM completions WHERE day_key = ? AND status = 'success'")
    .all(todayKey) as { account_id: string; task_id: string }[]

  const latestRunByAccount = new Map<string, RunStatsRow>()
  for (const run of todayRuns) latestRunByAccount.set(run.account_id, run)

  const todayByAccount: OverviewTodayAccount[] = accounts.map((account) => {
    const latest = latestRunByAccount.get(account.id)
    return {
      accountId: account.id,
      name: account.name,
      email: account.email,
      sessionState: account.sessionState,
      enabled: account.enabled,
      enabledTaskCount: account.enabledTaskCount,
      completedTaskIds: completions.filter((row) => row.account_id === account.id).map((row) => row.task_id),
      lastRun: latest ? { id: latest.id, status: latest.status, finishedAt: latest.finished_at } : null,
    }
  })

  const schedules = deps.schedules.list()
  const upcoming = schedules
    .filter((schedule) => schedule.enabled && schedule.nextRunAt)
    .sort((a, b) => (a.nextRunAt! < b.nextRunAt! ? -1 : 1))[0]

  const attention = accounts
    .filter((account) => account.enabled && account.sessionState !== 'connected')
    .map((account) => ({
      accountId: account.id,
      name: account.name,
      sessionState: account.sessionState,
      sessionMessage: account.sessionMessage,
    }))

  return {
    totalPoints: accounts.reduce((sum, account) => sum + account.points, 0),
    totalLifetimePoints: accounts.reduce((sum, account) => sum + account.lifetimePoints, 0),
    accountCount: accounts.length,
    connectedCount: accounts.filter((account) => account.enabled && account.sessionState === 'connected').length,
    needsHumanCount: accounts.filter((account) => account.sessionState === 'needs_human').length,
    today: {
      runCount: todayRuns.length,
      succeeded: countByStatus('succeeded'),
      partial: countByStatus('partial'),
      failed: countByStatus('failed'),
      needsHuman: countByStatus('needs_human'),
    },
    successRate7d,
    nextSchedule: upcoming ? { id: upcoming.id, name: upcoming.name, nextRunAt: upcoming.nextRunAt } : null,
    attention,
    recentRuns: deps.runs.listRuns({ limit: 6 }),
    todayByAccount,
    generatedAt: nowIso(),
  }
}
