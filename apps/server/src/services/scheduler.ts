import { randomBytes } from 'node:crypto'
import type {
  ScheduleAccountNextRun,
  ScheduleCreateInput,
  ScheduleDto,
  ScheduleUpdateInput,
} from '@rewards-console/contracts'
import { Cron } from 'croner'
import { serverT } from '../i18n'
import type { Db } from '../db/database'
import { parseJson } from '../db/database'
import { AppError, badRequest, errorMessage, notFound } from '../lib/errors'
import { newId } from '../lib/crypto'
import { isValidTimezone, nowIso } from '../lib/time'
import { listTaskMeta } from '../tasks/catalog'
import type { AccountRow, AccountsService } from './accounts'
import {
  planAccountRuns,
  randomWindowMinutesFromSeconds,
  randomWindowSecondsFromMinutes,
} from './schedule-planner'
import type { RunManager } from './runs'
import { assertKnownTaskIds, getEnabledTaskIds } from './task-settings'

interface ScheduleRow {
  id: string
  name: string
  cron_expr: string
  timezone: string
  enabled: number
  account_ids_json: string
  task_ids_json: string
  last_run_at: string | null
  random_window_seconds: number
  random_seed: string
  created_at: string
  updated_at: string
}

interface PendingAccountRow {
  id: string
  schedule_id: string
  batch_id: string
  account_id: string
  run_at: string
  status: 'pending' | 'triggered' | 'skipped' | 'cancelled'
  run_id: string | null
  reason: string | null
  created_at: string
  updated_at: string
}

const KNOWN_TASK_IDS = new Set(listTaskMeta().map((task) => task.id))
const DUE_POLL_MS = 500

function nextRunOf(cronExpr: string, timezone: string): Date | null {
  const job = new Cron(cronExpr, { timezone, paused: true })
  try {
    return job.nextRun() ?? null
  } finally {
    job.stop()
  }
}

export function validateCronExpression(cronExpr: string, timezone: string): void {
  if (!isValidTimezone(timezone)) {
    throw badRequest(
      'INVALID_TIMEZONE',
      serverT('请输入合法的 IANA 时区，例如 Asia/Shanghai', 'Enter a valid IANA time zone, e.g. Asia/Shanghai'),
    )
  }
  try {
    const job = new Cron(cronExpr, { timezone, paused: true })
    const next = job.nextRun()
    job.stop()
    if (!next) throw new Error(serverT('没有下一次触发时间', 'No next run time'))
  } catch (error) {
    throw badRequest(
      'INVALID_CRON',
      serverT(`cron 表达式不合法：${errorMessage(error)}`, `Invalid cron expression: ${errorMessage(error)}`),
    )
  }
}

export interface TriggerResult {
  queued: number
  skipped: number
}

export interface ScheduleServiceDeps {
  db: Db
  accounts: AccountsService
  runs: RunManager
  /** 待触发账号被跳过/取消后，让通知层检查所属批次是否已经可以合并发送。 */
  onBatchChanged?: (batchId: string) => void | Promise<void>
  onScheduleChanged?: () => void
}

export class ScheduleService {
  private readonly jobs = new Map<string, Cron>()
  private readonly firing = new Set<string>()
  private started = false
  private dueTimer: NodeJS.Timeout | null = null
  private processingDue = false

  constructor(private readonly deps: ScheduleServiceDeps) {}

  init(): void {
    if (this.started) return
    this.started = true
    this.rebuild()
    // 重启后补发已到点但仍 pending 的账号；未来的随机触发由定时扫描处理。
    void this.processDueScheduledRuns()
    this.dueTimer = setInterval(() => {
      void this.processDueScheduledRuns()
    }, DUE_POLL_MS)
    this.dueTimer.unref?.()
  }

  refresh(): void {
    if (!this.started) return
    this.rebuild()
  }

  private rows(): ScheduleRow[] {
    return this.deps.db.prepare('SELECT * FROM schedules ORDER BY created_at ASC, rowid ASC').all() as ScheduleRow[]
  }

  private getRow(id: string): ScheduleRow {
    const row = this.deps.db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as ScheduleRow | undefined
    if (!row) throw notFound(serverT('计划不存在', 'Schedule not found'))
    return row
  }

  private notifyBatchChanged(batchId: string): void {
    const callback = this.deps.onBatchChanged
    if (!callback) return
    void Promise.resolve(callback(batchId)).catch((error: unknown) => {
      console.warn('[调度器] 检查批次通知状态失败：', errorMessage(error))
    })
  }

  private resolveTargets(row: ScheduleRow): { targets: AccountRow[]; skipped: number; configured: number } {
    const configured = parseJson<string[]>(row.account_ids_json, [])
    const allEnabled = this.deps.accounts.listRows().filter((account) => account.enabled === 1)
    const selected = configured.length > 0
      ? allEnabled.filter((account) => configured.includes(account.id))
      : allEnabled
    const targets = selected.filter((account) => this.isScheduledTarget(account))
    return { targets, skipped: selected.length - targets.length, configured: configured.length }
  }

  /**
   * 计划可触发的账号：已连接；或处于 needs_human/expired 且保存了密码、自动登录开启——
   * 后者会入队并在计划运行内先尝试自动重新登录（unlinked 视为尚未连接/已主动断开，不自动登录）。
   */
  private isScheduledTarget(account: AccountRow): boolean {
    if (account.enabled !== 1) return false
    if (account.session_state === 'connected') return true
    if (account.session_state === 'needs_human' || account.session_state === 'expired') {
      return this.deps.runs.canAutoRelogin(account.id)
    }
    return false
  }

  private pendingRows(scheduleId: string): Pick<PendingAccountRow, 'account_id' | 'run_at'>[] {
    return this.deps.db
      .prepare(
        `SELECT account_id, run_at FROM scheduled_account_runs
         WHERE schedule_id = ? AND status = 'pending'
         ORDER BY run_at ASC, rowid ASC`,
      )
      .all(scheduleId) as Pick<PendingAccountRow, 'account_id' | 'run_at'>[]
  }

  /**
   * 下一次执行预览：
   * - 如果当前已有正在错峰触发的 pending 行，显示这些账号的实际待触发时间；
   * - 否则按下一次基准 cron 时间和当前可执行账号，确定性地计算每个账号的随机时间。
   * 预览与实际触发使用同一 planAccountRuns，因此刷新页面或重启服务后时间不变。
   */
  private upcomingFor(row: ScheduleRow): { nextRunAt: string | null; accountNextRuns: ScheduleAccountNextRun[] } {
    if (row.enabled !== 1) return { nextRunAt: null, accountNextRuns: [] }
    const pending = this.pendingRows(row.id)
    if (pending.length > 0) {
      return {
        nextRunAt: pending[0]?.run_at ?? null,
        accountNextRuns: pending.map((item) => ({ accountId: item.account_id, runAt: item.run_at })),
      }
    }
    const activeJob = this.jobs.get(row.id)
    let base: Date | null = activeJob?.nextRun() ?? null
    if (!base) {
      try {
        base = nextRunOf(row.cron_expr, row.timezone)
      } catch {
        base = null
      }
    }
    if (!base) return { nextRunAt: null, accountNextRuns: [] }
    const targets = this.resolveTargets(row).targets
    if (targets.length === 0) {
      // 没有可执行账号时退回基准 cron 时间，方便界面仍能展示计划节奏。
      return { nextRunAt: base.toISOString(), accountNextRuns: [] }
    }
    const plans = planAccountRuns(
      row.random_seed,
      base,
      targets.map((account) => account.id),
      row.random_window_seconds,
    )
    return {
      nextRunAt: plans[0]?.runAt ?? base.toISOString(),
      accountNextRuns: plans.map((item) => ({ accountId: item.accountId, runAt: item.runAt })),
    }
  }

  private toDto(row: ScheduleRow): ScheduleDto {
    const upcoming = this.upcomingFor(row)
    return {
      id: row.id,
      name: row.name,
      cronExpr: row.cron_expr,
      timezone: row.timezone,
      enabled: row.enabled === 1,
      accountIds: parseJson<string[]>(row.account_ids_json, []),
      taskIds: parseJson<string[]>(row.task_ids_json, []),
      randomWindowMinutes: randomWindowMinutesFromSeconds(row.random_window_seconds),
      lastRunAt: row.last_run_at,
      nextRunAt: upcoming.nextRunAt,
      accountNextRuns: upcoming.accountNextRuns,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  list(): ScheduleDto[] {
    return this.rows().map((row) => this.toDto(row))
  }

  get(id: string): ScheduleDto {
    return this.toDto(this.getRow(id))
  }

  private validateTargetIds(row: { accountIds?: string[]; taskIds?: string[] }): void {
    if (row.accountIds && row.accountIds.length > 0) {
      const known = new Set(this.deps.accounts.listRows().map((account) => account.id))
      for (const accountId of row.accountIds) {
        if (!known.has(accountId)) {
          throw badRequest('UNKNOWN_ACCOUNT', serverT('计划中包含了不存在的账号', 'Schedule contains an account that does not exist'))
        }
      }
    }
    if (row.taskIds && row.taskIds.length > 0) {
      for (const taskId of row.taskIds) {
        if (!KNOWN_TASK_IDS.has(taskId)) {
          throw badRequest('UNKNOWN_TASK', serverT(`未知任务：${taskId}`, `Unknown task: ${taskId}`))
        }
      }
    }
  }

  create(input: ScheduleCreateInput): ScheduleDto {
    validateCronExpression(input.cronExpr, input.timezone)
    this.validateTargetIds({ accountIds: input.accountIds, taskIds: input.taskIds })
    const now = nowIso()
    const id = newId('sch')
    const taskIds = input.taskIds ? assertKnownTaskIds(input.taskIds) : []
    const accountIds = [...new Set(input.accountIds ?? [])]
    const windowSeconds = randomWindowSecondsFromMinutes(input.randomWindowMinutes)
    this.deps.db
      .prepare(
        `INSERT INTO schedules
          (id, name, cron_expr, timezone, enabled, account_ids_json, task_ids_json,
           random_window_seconds, random_seed, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.name.trim(),
        input.cronExpr.trim(),
        input.timezone,
        input.enabled === false ? 0 : 1,
        JSON.stringify(accountIds),
        JSON.stringify(taskIds),
        windowSeconds,
        randomBytes(16).toString('hex'),
        now,
        now,
      )
    this.refresh()
    this.deps.onScheduleChanged?.()
    return this.get(id)
  }

  /** 取消某个计划尚未触发的账号行（计划被修改、停用或删除时），返回受影响的批次。 */
  private cancelPending(scheduleId: string, reason: string): string[] {
    const pending = this.deps.db
      .prepare("SELECT id, batch_id FROM scheduled_account_runs WHERE schedule_id = ? AND status = 'pending'")
      .all(scheduleId) as { id: string; batch_id: string }[]
    if (pending.length === 0) return []
    const now = nowIso()
    const update = this.deps.db.prepare(
      "UPDATE scheduled_account_runs SET status = 'cancelled', reason = ?, updated_at = ? WHERE id = ? AND status = 'pending'",
    )
    const run = this.deps.db.transaction(() => {
      for (const item of pending) update.run(reason, now, item.id)
    })
    run()
    return [...new Set(pending.map((item) => item.batch_id))]
  }

  update(id: string, input: ScheduleUpdateInput): ScheduleDto {
    const existing = this.getRow(id)
    const next = {
      name: input.name?.trim() ?? existing.name,
      cronExpr: input.cronExpr?.trim() ?? existing.cron_expr,
      timezone: input.timezone ?? existing.timezone,
      enabled: input.enabled === undefined ? existing.enabled === 1 : input.enabled,
      accountIds: input.accountIds ? [...new Set(input.accountIds)] : parseJson<string[]>(existing.account_ids_json, []),
      taskIds: input.taskIds ? assertKnownTaskIds(input.taskIds) : parseJson<string[]>(existing.task_ids_json, []),
      randomWindowSeconds:
        input.randomWindowMinutes === undefined
          ? existing.random_window_seconds
          : randomWindowSecondsFromMinutes(input.randomWindowMinutes),
    }
    validateCronExpression(next.cronExpr, next.timezone)
    this.validateTargetIds({ accountIds: next.accountIds, taskIds: next.taskIds })
    // 编辑计划会让当前随机窗口内尚未触发的账号失效，避免用旧安排继续跑新计划。
    const affectedBatches = this.cancelPending(
      id,
      next.enabled
        ? serverT('计划已修改，本次未执行的账号已取消', 'Schedule was modified; accounts not yet run were cancelled')
        : serverT('计划已停用，本次未执行的账号已取消', 'Schedule was disabled; accounts not yet run were cancelled'),
    )
    this.deps.db
      .prepare(
        `UPDATE schedules
         SET name = ?, cron_expr = ?, timezone = ?, enabled = ?, account_ids_json = ?, task_ids_json = ?,
             random_window_seconds = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        next.name,
        next.cronExpr,
        next.timezone,
        next.enabled ? 1 : 0,
        JSON.stringify(next.accountIds),
        JSON.stringify(next.taskIds),
        next.randomWindowSeconds,
        nowIso(),
        id,
      )
    this.refresh()
    this.deps.onScheduleChanged?.()
    for (const batchId of affectedBatches) this.notifyBatchChanged(batchId)
    return this.get(id)
  }

  delete(id: string): void {
    this.getRow(id)
    const affectedBatches = this.deps.db
      .prepare('SELECT DISTINCT batch_id FROM scheduled_account_runs WHERE schedule_id = ?')
      .all(id) as { batch_id: string }[]
    this.deps.db.prepare('DELETE FROM schedules WHERE id = ?').run(id)
    this.refresh()
    this.deps.onScheduleChanged?.()
    // 待触发行随计划级联删除；已排队的运行保留并继续完成。
    for (const batch of affectedBatches) this.notifyBatchChanged(batch.batch_id)
  }

  /**
   * 界面「立即触发」：不等待随机窗口，立刻为已连接账号排队；同一次触发共享批次，
   * 完成后只发一条合并通知。
   */
  triggerNow(id: string): TriggerResult {
    const row = this.getRow(id)
    const { targets, skipped: initiallySkipped } = this.resolveTargets(row)
    const selectedTaskIds = parseJson<string[]>(row.task_ids_json, [])
    let queued = 0
    let skipped = initiallySkipped
    let batchId: string | null = null
    const now = nowIso()
    for (const account of targets) {
      let taskIds: string[]
      try {
        taskIds = selectedTaskIds.length > 0 ? assertKnownTaskIds(selectedTaskIds) : getEnabledTaskIds(this.deps.db, account.id)
      } catch {
        skipped += 1
        continue
      }
      if (taskIds.length === 0) {
        skipped += 1
        continue
      }
      try {
        if (!batchId) {
          batchId = newId('bat')
          this.deps.db
            .prepare(
              `INSERT INTO run_batches (id, source, schedule_id, name, created_at)
               VALUES (?, 'schedule', ?, ?, ?)`,
            )
            .run(batchId, row.id, row.name, now)
        }
        this.deps.runs.enqueue({
          accountId: account.id,
          taskIds,
          trigger: 'schedule',
          scheduleId: row.id,
          batchId,
        })
        queued += 1
      } catch (error) {
        if (error instanceof AppError) {
          skipped += 1
        } else {
          skipped += 1
          console.warn('[调度器] 排队运行失败：', errorMessage(error))
        }
      }
    }
    if (queued === 0 && batchId) {
      this.deps.db.prepare('DELETE FROM run_batches WHERE id = ?').run(batchId)
    }
    this.deps.db.prepare('UPDATE schedules SET last_run_at = ? WHERE id = ?').run(now, id)
    return { queued, skipped }
  }

  private rebuild(): void {
    for (const job of this.jobs.values()) job.stop()
    this.jobs.clear()
    const rows = this.rows()
    for (const row of rows) {
      if (row.enabled !== 1) continue
      try {
        const job = new Cron(row.cron_expr, { timezone: row.timezone, protect: true }, (self) => {
          this.onCron(row.id, self.currentRun() ?? new Date())
        })
        this.jobs.set(row.id, job)
      } catch (error) {
        console.warn(`[调度器] 已跳过无效计划 ${row.id}：${errorMessage(error)}`)
      }
    }
  }

  /**
   * 按给定基准时间安排一次计划触发：为每个已连接账号生成确定的随机时间并写入待触发表。
   * 自动 cron 回调会传入实际基准时间；测试可直接传固定基准时间验证错峰安排。
   * 返回的 queued 表示已安排的账号数（稍后才真正入队），skipped 表示当时未连接的账号数。
   */
  scheduleOccurrence(id: string, baseAt: Date = new Date()): TriggerResult {
    const row = this.getRow(id)
    if (row.enabled !== 1) return { queued: 0, skipped: 0 }
    const { targets, skipped } = this.resolveTargets(row)
    const now = nowIso()
    this.deps.db.prepare('UPDATE schedules SET last_run_at = ? WHERE id = ?').run(now, id)
    if (targets.length === 0) {
      const message = `[调度器] 已触发 ${id}：没有已连接且启用的账号，跳过 ${skipped} 个`
      if (this.started) console.info(message)
      return { queued: 0, skipped }
    }
    const plans = planAccountRuns(
      row.random_seed,
      baseAt,
      targets.map((account) => account.id),
      row.random_window_seconds,
    )
    const batchId = newId('bat')
    const tx = this.deps.db.transaction(() => {
      this.deps.db
        .prepare(
          `INSERT INTO run_batches (id, source, schedule_id, name, created_at)
           VALUES (?, 'schedule', ?, ?, ?)`,
        )
        .run(batchId, row.id, row.name, now)
      const insertPending = this.deps.db.prepare(
        `INSERT INTO scheduled_account_runs
          (id, schedule_id, batch_id, account_id, run_at, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      for (const plan of plans) {
        insertPending.run(newId('sra'), row.id, batchId, plan.accountId, plan.runAt, now, now)
      }
    })
    tx()
    const windowLabel =
      row.random_window_seconds > 0
        ? `在 ${randomWindowMinutesFromSeconds(row.random_window_seconds)} 分钟随机窗口内错峰执行`
        : '立即执行'
    if (this.started) {
      console.info(
        `[调度器] 已安排 ${id}：${plans.length} 个账号将${windowLabel}${skipped > 0 ? `（跳过 ${skipped} 个未连接账号）` : ''}`,
      )
    }
    void this.processDueScheduledRuns()
    return { queued: plans.length, skipped }
  }

  private onCron(id: string, baseAt: Date): void {
    if (this.firing.has(id)) return
    this.firing.add(id)
    try {
      this.scheduleOccurrence(id, baseAt)
    } catch (error) {
      console.warn(`[调度器] 计划 ${id} 执行失败：${errorMessage(error)}`)
    } finally {
      this.firing.delete(id)
    }
  }

  /**
   * 到点账号的随机触发扫描。由定时器每 500ms 调用，也可在测试中手动调用。
   * 整个过程同步完成，避免同一 pending 行被并发处理；随后再异步检查批次通知。
   */
  processDueScheduledRuns(): void {
    if (this.processingDue || !this.started) return
    this.processingDue = true
    const affectedBatches = new Set<string>()
    try {
      const now = nowIso()
      const due = this.deps.db
        .prepare(
          `SELECT * FROM scheduled_account_runs
           WHERE status = 'pending' AND run_at <= ?
           ORDER BY run_at ASC, rowid ASC`,
        )
        .all(now) as PendingAccountRow[]
      for (const pending of due) {
        const updatedAt = nowIso()
        const markStopped = (status: 'skipped' | 'cancelled', reason: string): void => {
          const changed = this.deps.db
            .prepare(
              "UPDATE scheduled_account_runs SET status = ?, reason = ?, updated_at = ? WHERE id = ? AND status = 'pending'",
            )
            .run(status, reason, updatedAt, pending.id).changes
          if (changed > 0) affectedBatches.add(pending.batch_id)
        }
        const row = this.deps.db.prepare('SELECT * FROM schedules WHERE id = ?').get(pending.schedule_id) as
          | ScheduleRow
          | undefined
        if (!row || row.enabled !== 1) {
          markStopped('cancelled', serverT('计划已停用或删除，本次未执行', 'Schedule was disabled or deleted; not executed this time'))
          continue
        }
        const account = this.deps.db.prepare('SELECT * FROM accounts WHERE id = ?').get(pending.account_id) as
          | AccountRow
          | undefined
        if (!account || account.enabled !== 1) {
          markStopped('skipped', serverT('账号已停用或删除，已跳过', 'Account was disabled or deleted; skipped'))
          continue
        }
        if (!this.isScheduledTarget(account)) {
          markStopped('skipped', serverT('账号当前未连接，已跳过', 'Account is not connected; skipped'))
          continue
        }
        const selectedTaskIds = parseJson<string[]>(row.task_ids_json, [])
        let taskIds: string[]
        try {
          taskIds = selectedTaskIds.length > 0 ? assertKnownTaskIds(selectedTaskIds) : getEnabledTaskIds(this.deps.db, account.id)
        } catch {
          markStopped('skipped', serverT('任务配置无效，已跳过', 'Invalid task configuration; skipped'))
          continue
        }
        if (taskIds.length === 0) {
          markStopped('skipped', serverT('账号没有启用任务，已跳过', 'Account has no enabled tasks; skipped'))
          continue
        }
        try {
          const run = this.deps.runs.enqueue({
            accountId: account.id,
            taskIds,
            trigger: 'schedule',
            scheduleId: row.id,
            batchId: pending.batch_id,
          })
          this.deps.db
            .prepare(
              "UPDATE scheduled_account_runs SET status = 'triggered', run_id = ?, reason = NULL, updated_at = ? WHERE id = ? AND status = 'pending'",
            )
            .run(run.id, updatedAt, pending.id)
          console.info(
            `[调度器] 错峰触发 ${row.id}：账号 ${account.name} → 运行 ${run.id}${account.session_state !== 'connected' ? '（将尝试自动重新登录）' : ''}`,
          )
        } catch (error) {
          const reason =
            error instanceof AppError
              ? error.message
              : serverT(`排队失败：${errorMessage(error)}`, `Failed to enqueue: ${errorMessage(error)}`)
          markStopped('skipped', reason)
          console.warn(`[调度器] 错峰触发 ${row.id} 账号 ${account.name} 失败：${errorMessage(error)}`)
        }
      }
    } catch (error) {
      console.warn('[调度器] 处理待触发账号失败：', errorMessage(error))
    } finally {
      this.processingDue = false
    }
    for (const batchId of affectedBatches) this.notifyBatchChanged(batchId)
  }

  async shutdown(): Promise<void> {
    if (this.dueTimer) {
      clearInterval(this.dueTimer)
      this.dueTimer = null
    }
    for (const job of this.jobs.values()) job.stop()
    this.jobs.clear()
    this.started = false
  }
}
