import type { RunStatus, StepStatus } from '@rewards-console/contracts'
import type { Db } from '../db/database'
import { conflict } from '../lib/errors'
import { newId } from '../lib/crypto'
import { dateKeyInTimezone, nowIso } from '../lib/time'
import { getTaskMeta } from '../tasks/catalog'
import type { AccountsService } from './accounts'
import type { ScheduleService } from './scheduler'
import type { SettingsService } from './settings'
import { updateAccountTask } from './task-settings'

interface SeedProfile {
  name: string
  email: string
  points: number
  lifetime: number
  gainPerDay: number
  state: 'connected' | 'needs_human'
  stateMessage?: string
}

interface SeedRunSpec {
  daysAgo: number
  accountIndex: number
  status: RunStatus
}

const PROFILES: SeedProfile[] = [
  {
    name: '陈一',
    email: 'chenyi@example.com',
    points: 6840,
    lifetime: 31250,
    gainPerDay: 55,
    state: 'connected',
  },
  {
    name: '林溪',
    email: 'linxi@example.com',
    points: 5230,
    lifetime: 24680,
    gainPerDay: 48,
    state: 'connected',
  },
  {
    name: '小满',
    email: 'xiaoman@example.com',
    points: 3970,
    lifetime: 15820,
    gainPerDay: 38,
    state: 'needs_human',
    stateMessage: '演示会话已过期，请点击「连接账号」重新登录',
  },
]

const TASK_IDS = ['session.check', 'rewards.daily', 'rewards.search', 'rewards.activities', 'rewards.dailyTasks']

const DAY_MS = 24 * 60 * 60 * 1000

export const DEMO_RUN_MATRIX: SeedRunSpec[] = [
      // 每个账号分配最近五条运行。混入部分完成、失败与 needs_human 结果，
      // 这样无需在之后伪造真实结果，也能在界面中检查各种状态。
  ...[1, 2, 3, 4, 5].flatMap((daysAgo) => [
    { daysAgo, accountIndex: 0, status: 'succeeded' as RunStatus },
    { daysAgo, accountIndex: 1, status: 'succeeded' as RunStatus },
    { daysAgo, accountIndex: 2, status: 'succeeded' as RunStatus },
  ]),
]

        // 覆盖矩阵中的部分单元格，让历史结果更有变化。
const RUN_OVERRIDES: Record<string, RunStatus> = {
  '4:0': 'partial',
  '2:1': 'partial',
  '3:2': 'failed',
  '5:2': 'needs_human',
}

export interface DemoSeedResult {
  seeded: true
  accounts: number
  runs: number
  snapshots: number
  schedules: number
}

export class DemoSeedService {
  constructor(
    private readonly db: Db,
    private readonly accounts: AccountsService,
    private readonly settings: SettingsService,
    private readonly schedules: ScheduleService,
  ) {}

  available(): boolean {
    const count = (this.db.prepare('SELECT COUNT(*) AS count FROM accounts').get() as { count: number }).count
    return count === 0 && this.settings.get().mode === 'demo'
  }

  seed(): DemoSeedResult {
    if (!this.available()) {
      throw conflict('DEMO_SEED_UNAVAILABLE', '只有演示模式且还没有任何账号时，才能载入演示数据')
    }

    const timezone = this.settings.get().timezone
    const now = new Date()
    const createdAccounts: { id: string; profile: SeedProfile }[] = []

    for (const profile of PROFILES) {
      const account = this.accounts.create(
        {
          name: profile.name,
          email: profile.email,
          locale: 'zh-CN',
          timezone,
          notes: '演示账号 · 不会访问 Microsoft',
          enabled: true,
        },
        timezone,
      )
      if (profile.state === 'connected') {
        this.accounts.connectDemo(account.id)
      } else {
        this.accounts.setSessionState(account.id, 'needs_human', profile.stateMessage ?? '演示会话需要重新连接', {
          checkedNow: true,
        })
      }
      createdAccounts.push({ id: account.id, profile })
    }

    const nowMs = now.getTime()
    let snapshotCount = 0
    for (let accountIndex = 0; accountIndex < createdAccounts.length; accountIndex += 1) {
      const { id, profile } = createdAccounts[accountIndex]!
    // 生成截至账号当前余额、逐日单调递增的 30 天积分历史。
      const startPoints = Math.max(0, profile.points - 29 * profile.gainPerDay)
      const startLifetime = Math.max(0, profile.lifetime - 29 * profile.gainPerDay * 2)
      for (let i = 0; i < 30; i += 1) {
        const capturedAt = new Date(nowMs - (29 - i) * DAY_MS).toISOString()
        const available = startPoints + i * profile.gainPerDay
        const lifetime = startLifetime + i * profile.gainPerDay * 2
        this.db
          .prepare('INSERT INTO points_snapshots (account_id, captured_at, available, lifetime, source) VALUES (?, ?, ?, ?, ?)')
          .run(id, capturedAt, available, lifetime, 'seed')
        snapshotCount += 1
      }
      this.accounts.updatePoints(id, profile.points, profile.lifetime)
    }

    // 一个较小的非默认配置，用来展示按账号独立配置任务。
    const first = createdAccounts[0]!
    updateAccountTask(this.db, first.id, 'rewards.search', {
      config: { desktopCount: 2 },
    })

    let runCount = 0
    for (const spec of DEMO_RUN_MATRIX) {
      const override = RUN_OVERRIDES[`${spec.daysAgo}:${spec.accountIndex}`]
      this.seedRun(createdAccounts[spec.accountIndex]!, spec.daysAgo, override ?? spec.status, timezone)
      runCount += 1
    }

    // 让账号的 lastRunAt 与生成的演示历史保持一致。
    for (let accountIndex = 0; accountIndex < createdAccounts.length; accountIndex += 1) {
      const latest = this.db
        .prepare('SELECT MAX(finished_at) AS finishedAt FROM runs WHERE account_id = ?')
        .get(createdAccounts[accountIndex]!.id) as { finishedAt: string | null }
      if (latest.finishedAt) {
        this.db.prepare('UPDATE accounts SET last_run_at = ? WHERE id = ?').run(latest.finishedAt, createdAccounts[accountIndex]!.id)
      }
    }

    const allTaskIdsForSchedule: string[] = [...TASK_IDS]
    this.schedules.create({
      name: '每日早晨巡航',
      cronExpr: '0 8 * * *',
      timezone,
      enabled: true,
      accountIds: [],
      taskIds: [],
    })
    this.schedules.create({
      name: '午间轻量补跑',
      cronExpr: '30 12 * * *',
      timezone,
      enabled: true,
      accountIds: [createdAccounts[0]!.id, createdAccounts[1]!.id],
      taskIds: ['session.check', 'rewards.search'],
    })
    void allTaskIdsForSchedule

    return { seeded: true, accounts: createdAccounts.length, runs: runCount, snapshots: snapshotCount, schedules: 2 }
  }

  private seedRun(
    owner: { id: string; profile: SeedProfile },
    daysAgo: number,
    status: RunStatus,
    timezone: string,
  ): void {
    const accountIndex = createdAccountsIndex(owner.profile.email)
    const now = Date.now()
    const createdAtDate = new Date(now - daysAgo * DAY_MS - (accountIndex + 1) * 37 * 60 * 1000)
    const createdAt = createdAtDate.toISOString()
    const startedAtDate = new Date(createdAtDate.getTime() + 12_000)
    const startedAt = startedAtDate.toISOString()

    // 总计 3–7 分钟；每个任务占其中一段。
    const durations = [9, 14, 95, 42, 70]
    const stepStates: StepStatus[] = ['success', 'success', 'success', 'success', 'success']
    const stepMessages = [
      '会话体检通过（演示）',
      '每日活动完成（演示）',
      '完成 1 次搜索（演示）',
      '活动与连续打卡完成（演示）',
      '日常任务完成（演示）',
    ]
    let summary = '完成 5 项任务，+103 积分'

    if (status === 'partial') {
      stepStates[4] = 'failed'
      stepMessages[4] = '日常任务面板没有找到可完成的卡片'
      summary = '完成 4 项任务，失败 1 项'
    } else if (status === 'failed') {
      stepStates[2] = 'failed'
      stepMessages[2] = '搜索页加载超时，未能确认完成'
      stepStates[3] = 'skipped'
      stepMessages[3] = '前序任务失败，未执行'
      stepStates[4] = 'skipped'
      stepMessages[4] = '前序任务失败，未执行'
      summary = '本轮失败：搜索页加载超时'
    } else if (status === 'needs_human') {
      stepStates[0] = 'needs_human'
      stepMessages[0] = '登录状态已失效，请重新连接账号'
      stepStates[1] = 'skipped'
      stepStates[2] = 'skipped'
      stepStates[3] = 'skipped'
      stepStates[4] = 'skipped'
      stepMessages[1] = '等待人工处理，未执行'
      stepMessages[2] = '等待人工处理，未执行'
      stepMessages[3] = '等待人工处理，未执行'
      stepMessages[4] = '等待人工处理，未执行'
      summary = '等待人工处理'
    }

    const runId = newId('run')
    const trigger = 'schedule'
    this.db
      .prepare(
        `INSERT INTO runs
          (id, account_id, trigger_type, status, schedule_id, task_ids_json, created_at, started_at, finished_at, error, summary, needs_human_reason)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        runId,
        owner.id,
        trigger,
        status,
        JSON.stringify(TASK_IDS),
        createdAt,
        startedAt,
        null,
        status === 'failed' ? '搜索页加载超时，未能确认完成' : status === 'needs_human' ? '登录状态已失效，请重新连接账号' : null,
        summary,
        status === 'needs_human' ? '登录状态已失效，请重新连接账号' : null,
      )

    let cursor = startedAtDate.getTime()
    let lastLogAt = startedAtDate.getTime()
    for (let index = 0; index < TASK_IDS.length; index += 1) {
      const taskId = TASK_IDS[index]!
      const stepStart = new Date(cursor)
      const stepEnd = new Date(cursor + durations[index]! * 1000)
      const stepState = stepStates[index]!
      const stepId = newId('stp')
      this.db
        .prepare(
          `INSERT INTO run_steps
            (id, run_id, task_id, task_name, position, status, started_at, finished_at, message, detail_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          stepId,
          runId,
          taskId,
          getTaskMeta(taskId).name,
          index,
          stepState,
          stepStart.toISOString(),
          stepEnd.toISOString(),
          stepMessages[index]!,
          JSON.stringify({ seeded: true }),
        )
      this.db
        .prepare('INSERT INTO logs (run_id, ts, level, message, data_json) VALUES (?, ?, ?, ?, NULL)')
        .run(runId, stepStart.toISOString(), 'info', `开始 · ${getTaskMeta(taskId).name}`)
      if (stepState === 'success') {
        this.db
          .prepare('INSERT INTO logs (run_id, ts, level, message, data_json) VALUES (?, ?, ?, ?, NULL)')
          .run(runId, new Date(stepEnd.getTime() - 1000).toISOString(), 'success', `✓ ${stepMessages[index]}`)
      } else if (stepState === 'failed') {
        this.db
          .prepare('INSERT INTO logs (run_id, ts, level, message, data_json) VALUES (?, ?, ?, ?, NULL)')
          .run(runId, new Date(stepEnd.getTime() - 1000).toISOString(), 'error', `✗ ${stepMessages[index]}`)
      } else if (stepState === 'needs_human') {
        this.db
          .prepare('INSERT INTO logs (run_id, ts, level, message, data_json) VALUES (?, ?, ?, ?, NULL)')
          .run(runId, new Date(stepEnd.getTime() - 1000).toISOString(), 'warn', `! ${stepMessages[index]}`)
      } else if (stepState === 'skipped' || stepState === 'cancelled') {
        this.db
          .prepare('INSERT INTO logs (run_id, ts, level, message, data_json) VALUES (?, ?, ?, ?, NULL)')
          .run(runId, new Date(stepEnd.getTime() - 1000).toISOString(), 'info', `↷ ${stepMessages[index]}`)
      }
      cursor = stepEnd.getTime() + 1500
      lastLogAt = stepEnd.getTime()
    }

    const finishedAt = new Date(lastLogAt + 1000)
    this.db.prepare('UPDATE runs SET finished_at = ? WHERE id = ?').run(finishedAt.toISOString(), runId)
    this.db
      .prepare('INSERT INTO logs (run_id, ts, level, message, data_json) VALUES (?, ?, ?, ?, NULL)')
      .run(runId, finishedAt.toISOString(), 'info', `本轮运行结束 · ${statusLabel(status)} · ${summary}`)
    void timezone
  }
}

function createdAccountsIndex(email: string): number {
  return Math.max(0, PROFILES.findIndex((profile) => profile.email === email))
}

function statusLabel(status: RunStatus): string {
  switch (status) {
    case 'succeeded':
      return '已完成'
    case 'partial':
      return '部分完成'
    case 'failed':
      return '失败'
    case 'needs_human':
      return '需人工处理'
    case 'cancelled':
      return '已取消'
    case 'interrupted':
      return '被中断'
    default:
      return status
  }
}
