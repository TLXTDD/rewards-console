import type {
  AccountDto,
  LogLevel,
  RunDetailDto,
  RunDto,
  RunBatchResult,
  RunLogDto,
  RunStatus,
  RunStepDto,
  RunTrigger,
  StepStatus,
  TaskConfig,
} from '@rewards-console/contracts'
import { isTerminalRunStatus } from '@rewards-console/contracts'
import { serverT } from '../i18n'
import type { Db } from '../db/database'
import { parseJson } from '../db/database'
import { AppError, AbortRunError, badRequest, conflict, errorMessage, notFound } from '../lib/errors'
import { runStatusLabel } from '../lib/labels'
import type { RunEventBus } from '../lib/event-bus'
import { newId } from '../lib/crypto'
import { dateKeyInTimezone, nowIso } from '../lib/time'
import { applyTaskConfig, getTaskMeta, listTaskMeta } from '../tasks/catalog'
import type { TaskContext, TaskDefinition, TaskResult } from '../tasks/types'
import { abortableSleep } from '../tasks/types'
import type { AccountsService, AccountRow } from './accounts'
import type { SettingsService } from './settings'
import { assertKnownTaskIds, getEnabledTaskIds } from './task-settings'
import type { AutoReloginResult, LiveRuntime, LiveRunSession } from '../tasks/live-runtime'

export interface RunRow {
  id: string
  account_id: string
  trigger_type: RunTrigger
  status: RunStatus
  schedule_id: string | null
  task_ids_json: string
  created_at: string
  started_at: string | null
  finished_at: string | null
  error: string | null
  summary: string | null
  needs_human_reason: string | null
  batch_id: string | null
}

interface RunJoinRow extends RunRow {
  account_name: string
}

export interface StepRow {
  id: string
  run_id: string
  task_id: string
  task_name: string
  position: number
  status: StepStatus
  started_at: string | null
  finished_at: string | null
  message: string
  detail_json: string | null
}

interface LogRow {
  id: number
  run_id: string
  ts: string
  level: LogLevel
  message: string
  data_json: string | null
}

export interface EnqueueInput {
  accountId: string
  taskIds?: string[]
  trigger?: RunTrigger
  scheduleId?: string | null
  batchId?: string | null
}

export interface EnqueueBatchInput {
  accountIds: string[]
  taskIds?: string[]
  /** 批次显示名称（例如「立即运行」）；计划触发使用计划名称。 */
  name?: string
}

export interface RunManagerDeps {
  db: Db
  bus: RunEventBus
  accounts: AccountsService
  settings: SettingsService
  liveRuntime: LiveRuntime
  onRunFinished?: (detail: RunDetailDto) => void | Promise<void>
}

interface ActiveEntry {
  accountId: string
  controller: AbortController
  promise: Promise<void>
}

const TERMINAL_STEP_STATUSES: StepStatus[] = ['success', 'partial', 'skipped', 'failed', 'needs_human', 'cancelled']

function taskName(taskId: string): string {
  try {
    return getTaskMeta(taskId).name
  } catch {
    return taskId
  }
}

/** 英文积分短语：1 point / N points。 */
function pointsPhrase(points: number): string {
  return `${points} ${points === 1 ? 'point' : 'points'}`
}

export class RunManager {
  private readonly active = new Map<string, ActiveEntry>()
  private tickScheduled = false
  private ticking = false
  private shuttingDown = false
  private initialized = false

  constructor(private readonly deps: RunManagerDeps) {}

  /** 恢复上一个进程遗留的运行，并让仍在排队的运行继续执行。 */
  init(): void {
    if (this.initialized) return
    this.initialized = true
    const { db, bus } = this.deps
    const running = db.prepare("SELECT id FROM runs WHERE status = 'running'").all() as { id: string }[]
    const now = nowIso()
    for (const row of running) {
      db.prepare(
        `UPDATE run_steps SET status = 'cancelled', finished_at = COALESCE(finished_at, ?), message = CASE
           WHEN status IN ('queued','running') THEN ?
           ELSE message
         END
         WHERE run_id = ? AND status IN ('queued','running')`,
      ).run(now, serverT('服务重启，步骤被中断', 'Service restarted; step was interrupted'), row.id)
      db.prepare(
        "UPDATE runs SET status = 'interrupted', finished_at = ?, error = COALESCE(error, ?) WHERE id = ?",
      ).run(now, serverT('服务重启，运行被中断', 'Service restarted; run was interrupted'), row.id)
      const logId = this.appendLog(
        row.id,
        'warn',
        serverT('服务重启，这次运行被标记为中断', 'Service restarted; this run was marked as interrupted'),
      )
      if (logId === undefined) {
        // appendLog 已负责发布事件；没有订阅者时再发布一次也无副作用。
      }
      bus.emit(row.id)
      // 批次中的运行被中断后也交给通知层检查；单账号运行没有事件映射，不会发通知。
      this.notifyFinished(row.id)
    }
    this.scheduleTick()
  }

  kick(): void {
    this.scheduleTick()
  }

  private scheduleTick(): void {
    if (this.tickScheduled || this.shuttingDown) return
    this.tickScheduled = true
    queueMicrotask(() => {
      this.tickScheduled = false
      void this.tick()
    })
  }

  private async tick(): Promise<void> {
    if (this.ticking || this.shuttingDown) return
    this.ticking = true
    try {
      const concurrency = Math.max(1, Math.min(4, this.deps.settings.get().maxConcurrency))
      while (!this.shuttingDown && this.active.size < concurrency) {
        const queued = this.deps.db
          .prepare("SELECT id, account_id FROM runs WHERE status = 'queued' ORDER BY created_at ASC, rowid ASC")
          .all() as { id: string; account_id: string }[]
        const activeAccounts = new Set([...this.active.values()].map((entry) => entry.accountId))
        const next = queued.find((candidate) => !activeAccounts.has(candidate.account_id))
        if (!next) break
        this.start(next.id, next.account_id)
      }
    } finally {
      this.ticking = false
    }
  }

  private start(runId: string, accountId: string): void {
    const now = nowIso()
    const changed = this.deps.db
      .prepare("UPDATE runs SET status = 'running', started_at = ? WHERE id = ? AND status = 'queued'")
      .run(now, runId).changes
    if (changed === 0) return

    const controller = new AbortController()
    const entry: ActiveEntry = { accountId, controller, promise: Promise.resolve() }
    this.active.set(runId, entry)
    entry.promise = this.executeRun(runId, controller.signal)
      .catch((error: unknown) => this.handleFatal(runId, error))
      .finally(() => {
        this.active.delete(runId)
        this.scheduleTick()
      })
    this.deps.bus.emit(runId)
  }

  private handleFatal(runId: string, error: unknown): void {
    try {
      const row = this.deps.db.prepare('SELECT * FROM runs WHERE id = ?').get(runId) as RunRow | undefined
      if (!row || row.status !== 'running') return
      const now = nowIso()
      const message = serverT(`运行器异常：${errorMessage(error)}`, `Runner error: ${errorMessage(error)}`)
      this.deps.db
        .prepare(
          "UPDATE run_steps SET status = 'cancelled', finished_at = ?, message = ? WHERE run_id = ? AND status NOT IN ('success','partial','skipped','failed','needs_human','cancelled')",
        )
        .run(now, serverT('运行器异常，步骤未完成', 'Runner error; step did not finish'), runId)
      this.deps.db
        .prepare("UPDATE runs SET status = 'failed', finished_at = ?, error = ?, summary = ? WHERE id = ?")
        .run(now, message, serverT('运行器异常', 'Runner error'), runId)
      this.appendLog(runId, 'error', message)
      this.deps.bus.emit(runId)
      this.notifyFinished(runId)
    } catch (fatalError) {
      console.error('[运行] 将运行标记为失败时出错', runId, fatalError)
    }
  }

  private getRunRow(runId: string): RunJoinRow | undefined {
    const row = this.deps.db
      .prepare('SELECT r.*, a.name AS account_name FROM runs r JOIN accounts a ON a.id = r.account_id WHERE r.id = ?')
      .get(runId) as RunJoinRow | undefined
    return row
  }

  private getStepRows(runId: string): StepRow[] {
    return this.deps.db
      .prepare('SELECT * FROM run_steps WHERE run_id = ? ORDER BY position ASC')
      .all(runId) as StepRow[]
  }

  private toRunDto(row: RunJoinRow): RunDto {
    const taskIds = parseJson<string[]>(row.task_ids_json, [])
    return {
      id: row.id,
      accountId: row.account_id,
      accountName: row.account_name,
      trigger: row.trigger_type,
      status: row.status,
      scheduleId: row.schedule_id,
      batchId: row.batch_id ?? null,
      taskIds,
      taskNames: taskIds.map(taskName),
      createdAt: row.created_at,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      error: row.error,
      summary: row.summary,
      needsHumanReason: row.needs_human_reason,
    }
  }

  private toStepDto(row: StepRow): RunStepDto {
    return {
      id: row.id,
      runId: row.run_id,
      taskId: row.task_id,
      taskName: row.task_name,
      position: row.position,
      status: row.status,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      message: row.message,
      detail: parseJson<Record<string, unknown> | null>(row.detail_json, null),
    }
  }

  private toLogDto(row: LogRow): RunLogDto {
    return {
      id: row.id,
      ts: row.ts,
      level: row.level,
      message: row.message,
      data: parseJson<Record<string, unknown> | null>(row.data_json, null),
    }
  }

  getRunDto(runId: string): RunDto {
    const row = this.getRunRow(runId)
    if (!row) throw notFound(serverT('运行记录不存在', 'Run record not found'))
    return this.toRunDto(row)
  }

  getDetail(runId: string): RunDetailDto {
    const row = this.getRunRow(runId)
    if (!row) throw notFound(serverT('运行记录不存在', 'Run record not found'))
    const logs = this.deps.db.prepare('SELECT * FROM logs WHERE run_id = ? ORDER BY id ASC').all(runId) as LogRow[]
    return {
      run: this.toRunDto(row),
      steps: this.getStepRows(runId).map((step) => this.toStepDto(step)),
      logs: logs.map((log) => this.toLogDto(log)),
    }
  }

  listRuns(options: { accountId?: string; status?: RunStatus; limit?: number } = {}): RunDto[] {
    const limit = Math.max(1, Math.min(200, options.limit ?? 60))
    const where: string[] = []
    const params: (string | number)[] = []
    if (options.accountId) {
      where.push('r.account_id = ?')
      params.push(options.accountId)
    }
    if (options.status) {
      where.push('r.status = ?')
      params.push(options.status)
    }
    const sql = `SELECT r.*, a.name AS account_name FROM runs r JOIN accounts a ON a.id = r.account_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY r.created_at DESC, r.rowid DESC LIMIT ?`
    const rows = this.deps.db.prepare(sql).all(...params, limit) as RunJoinRow[]
    return rows.map((row) => this.toRunDto(row))
  }

  private assertNoActiveRun(accountId: string): void {
    const active = this.deps.db
      .prepare("SELECT id FROM runs WHERE account_id = ? AND status IN ('queued','running') LIMIT 1")
      .get(accountId) as { id: string } | undefined
    if (active) {
      throw conflict('ACCOUNT_BUSY', serverT('该账号已有排队或运行中的任务，请稍候', 'This account already has a queued or running task; please wait'))
    }
  }

  enqueue(input: EnqueueInput): RunDto {
    const account = this.deps.accounts.requireRow(input.accountId)
    if (account.enabled !== 1) {
      throw conflict('ACCOUNT_DISABLED', serverT('这个账号已停用，请先启用或重新连接', 'This account is disabled; enable it or reconnect first'))
    }
    this.assertNoActiveRun(account.id)

    let taskIds: string[]
    if (input.taskIds !== undefined) {
      taskIds = assertKnownTaskIds(input.taskIds)
      if (taskIds.length === 0) {
        throw badRequest('NO_TASKS', serverT('请至少选择一个要执行的任务', 'Select at least one task to run'))
      }
    } else {
      taskIds = getEnabledTaskIds(this.deps.db, account.id)
      if (taskIds.length === 0) {
        throw badRequest('NO_TASKS_ENABLED', serverT('这个账号还没有启用任务，请先在任务页启用', 'This account has no enabled tasks; enable some on the Tasks page first'))
      }
    }

    const now = nowIso()
    const runId = newId('run')
    const create = this.deps.db.transaction(() => {
    // 在事务内再次检查，保证账号级互斥锁严密。
      this.assertNoActiveRun(account.id)
      this.deps.db
        .prepare(
          `INSERT INTO runs (id, account_id, trigger_type, status, schedule_id, batch_id, task_ids_json, created_at)
           VALUES (?, ?, ?, 'queued', ?, ?, ?, ?)`,
        )
        .run(
          runId,
          account.id,
          input.trigger ?? 'manual',
          input.scheduleId ?? null,
          input.batchId ?? null,
          JSON.stringify(taskIds),
          now,
        )
      const insertStep = this.deps.db.prepare(
        `INSERT INTO run_steps (id, run_id, task_id, task_name, position, status, message)
         VALUES (?, ?, ?, ?, ?, 'queued', '')`,
      )
      taskIds.forEach((taskId, index) => {
        insertStep.run(newId('stp'), runId, taskId, taskName(taskId), index)
      })
    })
    create()
    this.deps.bus.emit(runId)
    this.scheduleTick()
    return this.getRunDto(runId)
  }

  /**
   * 一次「立即运行」选中多个账号时，创建共享批次并逐个排队。
   * 部分账号失败（忙碌/停用/无任务）不影响其它账号；全部失败时不留下空批次。
   */
  enqueueBatch(input: EnqueueBatchInput): RunBatchResult {
    const accountIds = [...new Set(input.accountIds)]
    const batchId = newId('bat')
    this.deps.db
      .prepare(
        `INSERT INTO run_batches (id, source, schedule_id, name, created_at)
         VALUES (?, 'manual', NULL, ?, ?)`,
      )
      .run(batchId, input.name?.trim() || serverT('立即运行', 'Run now'), nowIso())
    const runs: RunDto[] = []
    const failures: RunBatchResult['failures'] = []
    for (const accountId of accountIds) {
      try {
        runs.push(this.enqueue({ accountId, taskIds: input.taskIds, trigger: 'manual', batchId }))
      } catch (error) {
        failures.push({
          accountId,
          code: error instanceof AppError ? error.code : 'INTERNAL_ERROR',
          message: errorMessage(error),
        })
      }
    }
    if (runs.length === 0) {
      this.deps.db.prepare('DELETE FROM run_batches WHERE id = ?').run(batchId)
      return { batchId: null, runs, failures }
    }
    return { batchId, runs, failures }
  }

  async cancelRun(runId: string): Promise<RunDto> {
    const row = this.getRunRow(runId)
    if (!row) throw notFound(serverT('运行记录不存在', 'Run record not found'))
    if (isTerminalRunStatus(row.status)) {
      throw conflict('RUN_NOT_ACTIVE', serverT('这次运行已经结束，不能取消', 'This run has already finished and cannot be cancelled'))
    }
    if (row.status === 'queued') {
      const now = nowIso()
      const cancelledMessage = serverT('运行已取消', 'Run cancelled')
      const cancelledSummary = serverT('已取消', 'Cancelled')
      const cancel = this.deps.db.transaction(() => {
        this.deps.db
          .prepare("UPDATE runs SET status = 'cancelled', finished_at = ?, error = ?, summary = ? WHERE id = ? AND status = 'queued'")
          .run(now, cancelledMessage, cancelledSummary, runId)
        this.deps.db
          .prepare("UPDATE run_steps SET status = 'cancelled', finished_at = ?, message = ? WHERE run_id = ? AND status = 'queued'")
          .run(now, cancelledMessage, runId)
      })
      cancel()
      this.appendLog(runId, 'warn', serverT('运行在开始前被取消', 'Run cancelled before it started'))
      this.deps.bus.emit(runId)
      // 批次里的排队运行被取消后，可能已经是该批次最后一个结束的成员。
      this.notifyFinished(runId)
      return this.getRunDto(runId)
    }

    const entry = this.active.get(runId)
    if (entry) {
      this.appendLog(runId, 'warn', serverT('收到取消请求，正在停止当前任务…', 'Cancellation requested; stopping the current task…'))
      entry.controller.abort()
      this.deps.bus.emit(runId)
      return this.getRunDto(runId)
    }

    // 没有活动 worker 的 running 记录不应永远悬空。
    const now = nowIso()
    const cancelledMessage = serverT('运行已取消', 'Run cancelled')
    const cancelledSummary = serverT('已取消', 'Cancelled')
    this.deps.db
      .prepare("UPDATE runs SET status = 'cancelled', finished_at = ?, error = ?, summary = ? WHERE id = ?")
      .run(now, cancelledMessage, cancelledSummary, runId)
    this.appendLog(runId, 'warn', cancelledMessage)
    this.deps.bus.emit(runId)
    return this.getRunDto(runId)
  }

  retryRun(runId: string): RunDto {
    const row = this.getRunRow(runId)
    if (!row) throw notFound(serverT('运行记录不存在', 'Run record not found'))
    return this.enqueue({
      accountId: row.account_id,
      taskIds: parseJson<string[]>(row.task_ids_json, []),
      trigger: 'retry',
    })
  }

  private appendLog(
    runId: string,
    level: LogLevel,
    message: string,
    data?: Record<string, unknown>,
  ): number | undefined {
    try {
      const result = this.deps.db
        .prepare('INSERT INTO logs (run_id, ts, level, message, data_json) VALUES (?, ?, ?, ?, ?)')
        .run(runId, nowIso(), level, message, data ? JSON.stringify(data) : null)
      this.deps.bus.emit(runId)
      return Number(result.lastInsertRowid)
    } catch {
      return undefined
    }
  }

  private notifyFinished(runId: string): void {
    const callback = this.deps.onRunFinished
    if (!callback) return
    try {
      const detail = this.getDetail(runId)
      void Promise.resolve(callback(detail)).catch((error: unknown) => {
        console.error('[运行] 运行结束通知回调执行失败：', errorMessage(error))
      })
    } catch (error) {
      console.error('[运行] 读取运行记录以发送通知时出错：', errorMessage(error))
    }
  }

  private finishEarly(
    runId: string,
    account: AccountRow,
    status: 'failed' | 'needs_human',
    message: string,
    summary: string,
  ): void {
    const now = nowIso()
    const active = this.deps.db.prepare('SELECT * FROM run_steps WHERE run_id = ?').all(runId) as StepRow[]
    this.deps.db
      .prepare(
        "UPDATE run_steps SET status = 'skipped', finished_at = ?, message = ? WHERE run_id = ? AND status NOT IN ('success','partial','skipped','failed','needs_human','cancelled')",
      )
      .run(now, serverT('前置检查未通过，任务未执行', 'Pre-check failed; task was not executed'), runId)
    this.deps.db
      .prepare(
        `UPDATE runs SET status = ?, finished_at = ?, error = ?, summary = ?, needs_human_reason = ?
         WHERE id = ?`,
      )
      .run(status, now, message, summary, status === 'needs_human' ? message : null, runId)
    this.deps.db.prepare('UPDATE accounts SET last_run_at = ? WHERE id = ?').run(now, account.id)
    this.appendLog(runId, status === 'needs_human' ? 'warn' : 'error', message)
    this.deps.bus.emit(runId)
    this.notifyFinished(runId)
    void active
  }

  private recordSnapshot(accountId: string, source: string): void {
    const account = this.deps.accounts.getRow(accountId)
    if (!account) return
    this.deps.db
      .prepare('INSERT INTO points_snapshots (account_id, captured_at, available, lifetime, source) VALUES (?, ?, ?, ?, ?)')
      .run(accountId, nowIso(), account.points, account.lifetime_points, source)
  }

  private async executeRun(runId: string, signal: AbortSignal): Promise<void> {
    const initialRun = this.deps.db.prepare('SELECT * FROM runs WHERE id = ?').get(runId) as RunRow | undefined
    if (!initialRun) return
    let account = this.deps.accounts.getRow(initialRun.account_id)
    if (!account) return
    const scheduledRun = initialRun.trigger_type === 'schedule'
    // 每次计划运行最多自动重新登录一次，避免凭据失效/验证码页面下反复尝试。
    let autoReloginAttempted = false

    if (account.enabled !== 1) {
      this.finishEarly(
        runId,
        account,
        'failed',
        serverT('账号已停用，本轮任务未执行', 'Account is disabled; tasks were not run this round'),
        serverT('账号已停用', 'Account disabled'),
      )
      return
    }
    if (account.session_state !== 'connected') {
      const recoverable =
        scheduledRun &&
        (account.session_state === 'needs_human' || account.session_state === 'expired') &&
        this.deps.liveRuntime.canAutoRelogin(this.deps.accounts.toDto(account))
      if (recoverable) {
        autoReloginAttempted = true
        const outcome = await this.tryScheduledAutoRelogin(runId, account, signal)
        if (signal.aborted) {
          await this.finalizeCancelled(runId, account)
          return
        }
        if (outcome.ok) {
          account = this.deps.accounts.requireRow(account.id)
        } else {
          const text = outcome.message
          this.deps.accounts.setSessionState(account.id, 'needs_human', text, { checkedNow: true })
          account = this.deps.accounts.requireRow(account.id)
          this.finishEarly(
            runId,
            account,
            'needs_human',
            serverT(`${text}；本轮任务未执行`, `${text}; tasks were not run this round`),
            serverT('等待人工处理', 'Waiting for manual attention'),
          )
          return
        }
      } else {
        const text = account.session_state === 'needs_human'
          ? account.session_message ||
            serverT('账号需要人工处理，请先在账号页完成连接', 'Account needs attention; complete the connection on the Accounts page first')
          : serverT('账号尚未连接，请先在账号页完成登录/连接', 'Account is not connected; sign in or connect on the Accounts page first')
        this.deps.accounts.setSessionState(account.id, 'needs_human', text, { checkedNow: true })
        account = this.deps.accounts.requireRow(account.id)
        this.finishEarly(
          runId,
          account,
          'needs_human',
          serverT(`${text}；本轮任务未执行`, `${text}; tasks were not run this round`),
          serverT('等待人工处理', 'Waiting for manual attention'),
        )
        return
      }
    }

    const settings = this.deps.settings.get()
    let liveSession: LiveRunSession | null = null
    try {
      liveSession = await this.deps.liveRuntime.createSession(this.deps.accounts.toDto(account), runId)
    } catch (error) {
      if (signal.aborted) {
        await this.finalizeCancelled(runId, account)
        return
      }
      const message = serverT(`无法启动浏览器：${errorMessage(error)}`, `Unable to start browser: ${errorMessage(error)}`)
      this.finishEarly(runId, account, 'failed', message, serverT('浏览器会话启动失败', 'Browser session failed to start'))
      return
    }

    let needsHuman = false
    try {
      const steps = this.getStepRows(runId)
      let earned = 0

      for (let index = 0; index < steps.length; index += 1) {
        const step = steps[index]!
        const remaining = steps.slice(index)

        if (signal.aborted) {
          this.markCancelled(runId, remaining)
          break
        }

        const dayKey = dateKeyInTimezone(new Date(), account.timezone || settings.timezone)
        const completed = this.deps.db
          .prepare("SELECT 1 AS ok FROM completions WHERE account_id = ? AND task_id = ? AND day_key = ? AND status = 'success'")
          .get(account.id, step.task_id, dayKey)
        if (completed) {
          this.deps.db
            .prepare("UPDATE run_steps SET status = 'skipped', started_at = COALESCE(started_at, ?), finished_at = ?, message = ? WHERE id = ?")
            .run(
              nowIso(),
              nowIso(),
              serverT('今日已完成，跳过重复执行', 'Already completed today; skipping duplicate run'),
              step.id,
            )
          this.appendLog(
            runId,
            'info',
            serverT(
              `↷ ${step.task_name} 今日已完成，跳过重复执行`,
              `↷ ${step.task_name} already completed today; skipping duplicate run`,
            ),
          )
          continue
        }

        const now = nowIso()
        this.deps.db
          .prepare("UPDATE run_steps SET status = 'running', started_at = ?, finished_at = NULL, message = '' WHERE id = ?")
          .run(now, step.id)
        this.appendLog(runId, 'info', serverT(`开始 · ${step.task_name}`, `Started · ${step.task_name}`))

        let config: TaskConfig = {}
        let definition: TaskDefinition | null = null
        let configError: TaskResult | null = null
        try {
          definition = getTaskMeta(step.task_id)
          const stored = this.deps.accounts.getTaskConfig(account.id, step.task_id)
          config = applyTaskConfig(step.task_id, stored ?? definition.defaultConfig)
        } catch (error) {
          configError = {
            status: 'failed',
            code: 'INVALID_TASK_CONFIG',
            message: serverT(`任务配置不合法：${errorMessage(error)}`, `Invalid task config: ${errorMessage(error)}`),
          }
        }

        let result: TaskResult = {
          status: 'failed',
          code: 'TASK_EXCEPTION',
          message: serverT('任务执行异常', 'Task execution error'),
        }
        let abortedDuringTask = false
        if (configError) {
          result = configError
        } else if (!definition) {
          result = { status: 'failed', code: 'UNKNOWN_TASK', message: serverT('未知任务', 'Unknown task') }
        } else {
          // 计划运行中，任务若因登录失效进入 needs_human，自动重新登录一次并重试当前任务。
          for (;;) {
            const ctx: TaskContext = {
              runId,
              account: this.deps.accounts.toDto(account),
              config,
              signal,
              log: (level, message, data) => {
                this.appendLog(runId, level, message, data)
              },
              sleep: (ms) => abortableSleep(ms, signal),
            }
            try {
              result = await liveSession!.executeTask(definition, ctx)
            } catch (error) {
              if (signal.aborted || error instanceof AbortRunError) {
                abortedDuringTask = true
                break
              }
              result = {
                status: 'failed',
                code: 'TASK_EXCEPTION',
                message: serverT(`任务执行异常：${errorMessage(error)}`, `Task execution error: ${errorMessage(error)}`),
              }
            }
            if (abortedDuringTask || signal.aborted) break
            const loginLost = result.status === 'needs_human' && result.reason === 'login'
            if (!scheduledRun || !loginLost) break
            if (!this.deps.liveRuntime.canAutoRelogin(this.deps.accounts.toDto(account))) {
              this.appendLog(
                runId,
                'warn',
                serverT(
                  '账号未保存密码或自动登录已关闭，无法自动重新登录；等待人工处理',
                  'No saved password or auto-login is disabled; cannot re-login automatically. Waiting for manual attention.',
                ),
              )
              break
            }
            if (autoReloginAttempted) break
            autoReloginAttempted = true
            // 先释放当前运行浏览器占用的 profile，自动重新登录完成后再开新会话重试任务。
            if (liveSession) {
              await liveSession.close().catch(() => undefined)
              liveSession = null
            }
            const outcome = await this.tryScheduledAutoRelogin(runId, account, signal)
            if (signal.aborted) break
            if (!outcome.ok) {
              result = {
                status: 'needs_human',
                reason: outcome.reason === 'challenge' ? 'challenge' : 'login',
                message: outcome.message,
              }
              break
            }
            account = this.deps.accounts.requireRow(account.id)
            try {
              liveSession = await this.deps.liveRuntime.createSession(this.deps.accounts.toDto(account), runId)
            } catch (error) {
              result = {
                status: 'needs_human',
                reason: 'unknown',
                message: serverT(
                  `自动重新登录成功，但无法重新打开浏览器：${errorMessage(error)}`,
                  `Automatic re-login succeeded, but the browser could not be reopened: ${errorMessage(error)}`,
                ),
              }
              break
            }
            this.appendLog(
              runId,
              'info',
              serverT('自动重新登录成功，正在重试当前任务…', 'Automatic re-login succeeded; retrying the current task…'),
            )
          }
        }

        if (abortedDuringTask || signal.aborted) {
          this.markCancelled(runId, remaining)
          break
        }

        const finishedAt = nowIso()
        let stepStatus: StepStatus = 'failed'
        let message = ''
        let detail: Record<string, unknown> | undefined
        if (result.status === 'success' || result.status === 'partial') {
          stepStatus = result.status === 'success' ? 'success' : 'partial'
          message = result.message
          const earnedNow = typeof result.pointsEarned === 'number' && Number.isFinite(result.pointsEarned)
            ? Math.max(0, Math.round(result.pointsEarned))
            : 0
          let credited = earnedNow
          if (result.pointsSnapshot && Number.isFinite(result.pointsSnapshot.available)) {
            const before = account.points
            const snapshotAvailable = Math.max(0, Math.round(result.pointsSnapshot.available))
            const currentRow = this.deps.accounts.requireRow(account.id)
            const snapshotLifetime = typeof result.pointsSnapshot.lifetime === 'number' && Number.isFinite(result.pointsSnapshot.lifetime)
              ? Math.max(0, Math.round(result.pointsSnapshot.lifetime))
              : Math.max(currentRow.lifetime_points, snapshotAvailable)
            this.deps.accounts.updatePoints(account.id, snapshotAvailable, snapshotLifetime)
            credited = Math.max(0, snapshotAvailable - before)
          } else if (earnedNow > 0) {
            this.deps.accounts.addPoints(account.id, earnedNow)
          }
          detail = { ...(result.detail ?? {}), ...(credited > 0 ? { pointsEarned: credited } : {}) }
          if (credited > 0) earned += credited
          if (result.status === 'success') {
            this.deps.db
              .prepare(
                `INSERT INTO completions (account_id, task_id, day_key, status, run_id, created_at)
                 VALUES (?, ?, ?, 'success', ?, ?)
                 ON CONFLICT(account_id, task_id, day_key) DO UPDATE SET
                   status = excluded.status, run_id = excluded.run_id, created_at = excluded.created_at`,
              )
              .run(account.id, step.task_id, dayKey, runId, finishedAt)
          }
          this.deps.db
            .prepare('UPDATE run_steps SET status = ?, finished_at = ?, message = ?, detail_json = ? WHERE id = ?')
            .run(stepStatus, finishedAt, message, detail ? JSON.stringify(detail) : null, step.id)
        } else if (result.status === 'needs_human') {
          stepStatus = 'needs_human'
          message = result.message
          detail = { reason: result.reason }
          this.deps.db
            .prepare('UPDATE run_steps SET status = ?, finished_at = ?, message = ?, detail_json = ? WHERE id = ?')
            .run(stepStatus, finishedAt, message, JSON.stringify(detail), step.id)
          this.deps.accounts.setSessionState(account.id, 'needs_human', result.message, { checkedNow: true })
          this.appendLog(runId, 'warn', `! ${result.message}`)
          needsHuman = true
        } else {
          stepStatus = 'failed'
          message = result.message
          const failedResult = result as Extract<TaskResult, { status: 'failed' }>
          detail = { ...(failedResult.detail ?? {}), code: failedResult.code }
          this.deps.db
            .prepare('UPDATE run_steps SET status = ?, finished_at = ?, message = ?, detail_json = ? WHERE id = ?')
            .run(stepStatus, finishedAt, message, JSON.stringify(detail), step.id)
        }

        if (result.status === 'success') this.appendLog(runId, 'success', `✓ ${result.message}`)
        else if (result.status === 'partial') this.appendLog(runId, 'warn', `△ ${result.message}`)
        else if (result.status === 'failed') this.appendLog(runId, 'error', `✗ ${result.message}`)

        account = this.deps.accounts.requireRow(account.id)

        if (needsHuman) {
          const rest = steps.slice(index + 1)
          if (rest.length > 0) {
            this.deps.db
              .prepare("UPDATE run_steps SET status = 'skipped', finished_at = ?, message = ? WHERE run_id = ? AND position > ? AND status = 'queued'")
              .run(
                nowIso(),
                serverT('前序任务需要人工处理，未执行', 'Previous task needs attention; not executed'),
                runId,
                step.position,
              )
            this.appendLog(
              runId,
              'warn',
              serverT('已暂停这个账号的后续任务，请人工处理后重试', 'Paused remaining tasks for this account; retry after handling them manually'),
            )
          }
          break
        }
      }

      // 最终状态由已持久化的步骤推导，确保每条退出路径的结论一致。
      const finalSteps = this.getStepRows(runId)
      const counts = {
        success: finalSteps.filter((s) => s.status === 'success').length,
        skipped: finalSteps.filter((s) => s.status === 'skipped').length,
        partial: finalSteps.filter((s) => s.status === 'partial').length,
        failed: finalSteps.filter((s) => s.status === 'failed').length,
        needs_human: finalSteps.filter((s) => s.status === 'needs_human').length,
        cancelled: finalSteps.filter((s) => s.status === 'cancelled').length,
      }
      const completedCount = counts.success + counts.skipped
      const cancelledSummary = serverT('运行已取消', 'Run cancelled')
      let status: RunStatus
      let summary: string
      let error: string | null = null
      let needsReason: string | null = null
      if (signal.aborted || counts.cancelled > 0) {
        status = 'cancelled'
        summary = cancelledSummary
        error = cancelledSummary
      } else if (counts.needs_human > 0) {
        const step = finalSteps.find((s) => s.status === 'needs_human')
        status = 'needs_human'
        summary = serverT('等待人工处理', 'Waiting for manual attention')
        error = step?.message ?? serverT('需要人工处理', 'Manual attention required')
        needsReason = error
      } else if (counts.failed > 0 || counts.partial > 0) {
        const failedStep = finalSteps.find((s) => s.status === 'failed')
        const allFailed = counts.success + counts.skipped + counts.partial === 0
        status = allFailed ? 'failed' : 'partial'
        const zhSummary = `完成 ${completedCount} 项${counts.partial > 0 ? `，部分完成 ${counts.partial} 项` : ''}${counts.failed > 0 ? `，失败 ${counts.failed} 项` : ''}${earned > 0 ? `，+${earned} 积分` : ''}`
        const enParts = [
          completedCount > 0 ? `completed ${completedCount} ${completedCount === 1 ? 'task' : 'tasks'}` : '',
          counts.partial > 0 ? `${counts.partial} partially completed` : '',
          counts.failed > 0 ? `${counts.failed} failed` : '',
          earned > 0 ? `+${pointsPhrase(earned)}` : '',
        ].filter(Boolean)
        const enSummary = enParts.join(', ').replace(/^./, (first) => first.toUpperCase())
        summary = serverT(zhSummary, enSummary)
        error = allFailed ? (failedStep?.message ?? serverT('任务失败', 'Task failed')) : null
      } else if (counts.success + counts.skipped === 0) {
        status = 'failed'
        summary = serverT('没有任务可执行', 'No tasks to run')
        error = summary
      } else {
        status = 'succeeded'
        const zhSummary = `${counts.success > 0 ? `完成 ${counts.success} 项任务` : '今日任务已完成'}${counts.skipped > 0 ? `，跳过 ${counts.skipped} 项` : ''}${earned > 0 ? `，+${earned} 积分` : ''}`
        const enParts = [
          counts.success > 0
            ? `completed ${counts.success} ${counts.success === 1 ? 'task' : 'tasks'}`
            : "today's tasks are already complete",
          counts.skipped > 0 ? `skipped ${counts.skipped}` : '',
          earned > 0 ? `+${pointsPhrase(earned)}` : '',
        ].filter(Boolean)
        const enSummary = enParts.join(', ').replace(/^./, (first) => first.toUpperCase())
        summary = serverT(zhSummary, enSummary)
      }
      if (signal.aborted && counts.needs_human > 0) {
        status = 'cancelled'
        summary = cancelledSummary
        error = cancelledSummary
        needsReason = null
      }

      const finishedAt = nowIso()
      this.deps.db
        .prepare(
          `UPDATE runs SET status = ?, finished_at = ?, error = ?, summary = ?, needs_human_reason = ? WHERE id = ?`,
        )
        .run(status, finishedAt, error, summary, needsReason, runId)
      this.deps.db.prepare('UPDATE accounts SET last_run_at = ? WHERE id = ?').run(finishedAt, account.id)
      if (status !== 'cancelled') this.recordSnapshot(account.id, 'run')
      this.appendLog(
        runId,
        'info',
        serverT(
          `本轮运行结束 · ${runStatusLabel(status)} · ${summary}`,
          `Run finished · ${runStatusLabel(status)} · ${summary}`,
        ),
      )
      this.deps.bus.emit(runId)
      this.notifyFinished(runId)
    } finally {
      if (liveSession) {
        try {
          await liveSession.close()
        } catch {
    // 运行结果已经持久化，清理工作只是尽力而为。
        }
      }
    }
  }

  private markCancelled(runId: string, remaining: StepRow[]): void {
    const now = nowIso()
    const cancelledMessage = serverT('运行已取消', 'Run cancelled')
    for (const step of remaining) {
      if (TERMINAL_STEP_STATUSES.includes(step.status)) continue
      this.deps.db
        .prepare("UPDATE run_steps SET status = 'cancelled', finished_at = ?, message = ? WHERE id = ?")
        .run(now, cancelledMessage, step.id)
    }
    this.appendLog(runId, 'warn', cancelledMessage)
  }

  private async finalizeCancelled(runId: string, account: AccountRow): Promise<void> {
    const now = nowIso()
    this.markCancelled(runId, this.getStepRows(runId))
    this.deps.db
      .prepare("UPDATE runs SET status = 'cancelled', finished_at = ?, error = ?, summary = ? WHERE id = ?")
      .run(now, serverT('运行已取消', 'Run cancelled'), serverT('已取消', 'Cancelled'), runId)
    this.deps.db.prepare('UPDATE accounts SET last_run_at = ? WHERE id = ?').run(now, account.id)
    this.deps.bus.emit(runId)
    this.notifyFinished(runId)
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true
    const entries = [...this.active.values()]
    for (const entry of entries) entry.controller.abort()
    await Promise.allSettled(entries.map((entry) => entry.promise))
  }

  activeCount(): number {
    return this.active.size
  }

  /** 计划触发时该账号是否具备自动重新登录条件（启用、保存密码且自动登录未关闭）。 */
  canAutoRelogin(accountId: string): boolean {
    const account = this.deps.accounts.getRow(accountId)
    if (!account || account.enabled !== 1) return false
    return this.deps.liveRuntime.canAutoRelogin(this.deps.accounts.toDto(account))
  }

  /**
   * 计划运行专用的自动重新登录：记录日志并调用运行器，在独立浏览器里用保存的密码登录。
   * 调用方必须先关闭当前运行会话（同一 profile 不能被两个 Chromium 同时使用）。
   */
  private async tryScheduledAutoRelogin(
    runId: string,
    account: AccountRow,
    signal: AbortSignal,
  ): Promise<AutoReloginResult> {
    this.appendLog(
      runId,
      'info',
      serverT('检测到登录失效，正在尝试自动重新登录…', 'Sign-in expired; attempting automatic re-login…'),
    )
    let outcome: AutoReloginResult
    try {
      outcome = await this.deps.liveRuntime.relogin(this.deps.accounts.toDto(account), { signal })
    } catch (error) {
      outcome = {
        ok: false,
        reason: 'sign_in_failed',
        message: serverT(
          `自动重新登录失败：${errorMessage(error)}`,
          `Automatic re-login failed: ${errorMessage(error)}`,
        ),
      }
    }
    if (outcome.ok) {
      this.appendLog(runId, 'success', outcome.message)
    } else {
      this.appendLog(runId, 'warn', outcome.message)
    }
    return outcome
  }
}
