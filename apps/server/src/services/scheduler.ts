import type { ScheduleCreateInput, ScheduleDto, ScheduleUpdateInput } from '@rewards-console/contracts'
import { Cron } from 'croner'
import type { Db } from '../db/database'
import { parseJson } from '../db/database'
import { AppError, badRequest, errorMessage, notFound } from '../lib/errors'
import { newId } from '../lib/crypto'
import { isValidTimezone, nowIso } from '../lib/time'
import { listTaskMeta } from '../tasks/catalog'
import type { AccountsService } from './accounts'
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
  created_at: string
  updated_at: string
}

const KNOWN_TASK_IDS = new Set(listTaskMeta().map((task) => task.id))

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
    throw badRequest('INVALID_TIMEZONE', '请输入合法的 IANA 时区，例如 Asia/Shanghai')
  }
  try {
    const job = new Cron(cronExpr, { timezone, paused: true })
    const next = job.nextRun()
    job.stop()
    if (!next) throw new Error('没有下一次触发时间')
  } catch (error) {
    throw badRequest('INVALID_CRON', `cron 表达式不合法：${errorMessage(error)}`)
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
  onScheduleChanged?: () => void
}

export class ScheduleService {
  private readonly jobs = new Map<string, Cron>()
  private firing = new Set<string>()
  private started = false

  constructor(private readonly deps: ScheduleServiceDeps) {}

  init(): void {
    if (this.started) return
    this.started = true
    this.rebuild()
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
    if (!row) throw notFound('计划不存在')
    return row
  }

  private nextRunFor(row: ScheduleRow): string | null {
    if (row.enabled !== 1) return null
    const active = this.jobs.get(row.id)?.nextRun()
    if (active) return active.toISOString()
    try {
      return nextRunOf(row.cron_expr, row.timezone)?.toISOString() ?? null
    } catch {
      return null
    }
  }

  private toDto(row: ScheduleRow): ScheduleDto {
    return {
      id: row.id,
      name: row.name,
      cronExpr: row.cron_expr,
      timezone: row.timezone,
      enabled: row.enabled === 1,
      accountIds: parseJson<string[]>(row.account_ids_json, []),
      taskIds: parseJson<string[]>(row.task_ids_json, []),
      lastRunAt: row.last_run_at,
      nextRunAt: this.nextRunFor(row),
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
        if (!known.has(accountId)) throw badRequest('UNKNOWN_ACCOUNT', '计划中包含了不存在的账号')
      }
    }
    if (row.taskIds && row.taskIds.length > 0) {
      for (const taskId of row.taskIds) {
        if (!KNOWN_TASK_IDS.has(taskId)) throw badRequest('UNKNOWN_TASK', `未知任务：${taskId}`)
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
    this.deps.db
      .prepare(
        `INSERT INTO schedules
          (id, name, cron_expr, timezone, enabled, account_ids_json, task_ids_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.name.trim(),
        input.cronExpr.trim(),
        input.timezone,
        input.enabled === false ? 0 : 1,
        JSON.stringify(accountIds),
        JSON.stringify(taskIds),
        now,
        now,
      )
    this.refresh()
    this.deps.onScheduleChanged?.()
    return this.get(id)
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
    }
    validateCronExpression(next.cronExpr, next.timezone)
    this.validateTargetIds({ accountIds: next.accountIds, taskIds: next.taskIds })
    this.deps.db
      .prepare(
        `UPDATE schedules
         SET name = ?, cron_expr = ?, timezone = ?, enabled = ?, account_ids_json = ?, task_ids_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        next.name,
        next.cronExpr,
        next.timezone,
        next.enabled ? 1 : 0,
        JSON.stringify(next.accountIds),
        JSON.stringify(next.taskIds),
        nowIso(),
        id,
      )
    this.refresh()
    this.deps.onScheduleChanged?.()
    return this.get(id)
  }

  delete(id: string): void {
    this.getRow(id)
    this.deps.db.prepare('DELETE FROM schedules WHERE id = ?').run(id)
    this.refresh()
    this.deps.onScheduleChanged?.()
  }

  triggerNow(id: string): TriggerResult {
    return this.fireById(id)
  }

  private resolveTargets(row: ScheduleRow): { targets: { id: string }[]; skipped: number; configured: number } {
    const configured = parseJson<string[]>(row.account_ids_json, [])
    const allEnabled = this.deps.accounts.listRows().filter((account) => account.enabled === 1)
    const selected = configured.length > 0
      ? allEnabled.filter((account) => configured.includes(account.id))
      : allEnabled
    const targets = selected.filter((account) => account.session_state === 'connected')
    return { targets, skipped: selected.length - targets.length, configured: configured.length }
  }

  private fireById(id: string): TriggerResult {
    const row = this.getRow(id)
    const { targets, skipped: initiallySkipped } = this.resolveTargets(row)
    const selectedTaskIds = parseJson<string[]>(row.task_ids_json, [])
    let queued = 0
    let skipped = initiallySkipped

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
        this.deps.runs.enqueue({ accountId: account.id, taskIds, trigger: 'schedule', scheduleId: row.id })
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

    this.deps.db.prepare('UPDATE schedules SET last_run_at = ? WHERE id = ?').run(nowIso(), id)
    if (queued === 0 && skipped > 0) {
      // 即使没有排队也更新 last_run_at：触发已经尝试过，界面可以据此展示。
    }
    return { queued, skipped }
  }

  private rebuild(): void {
    for (const job of this.jobs.values()) job.stop()
    this.jobs.clear()
    const rows = this.rows()
    for (const row of rows) {
      if (row.enabled !== 1) continue
      try {
        const job = new Cron(row.cron_expr, { timezone: row.timezone, protect: true }, () => {
          void this.onCron(row.id)
        })
        this.jobs.set(row.id, job)
      } catch (error) {
        console.warn(`[调度器] 已跳过无效计划 ${row.id}：${errorMessage(error)}`)
      }
    }
  }

  private async onCron(id: string): Promise<void> {
    if (this.firing.has(id)) return
    this.firing.add(id)
    try {
      const result = this.fireById(id)
      if (result.queued > 0 || result.skipped > 0) {
        console.info(`[调度器] 已触发 ${id}：排队 ${result.queued} 个，跳过 ${result.skipped} 个`)
      }
    } catch (error) {
      console.warn(`[调度器] 计划 ${id} 执行失败：${errorMessage(error)}`)
    } finally {
      this.firing.delete(id)
    }
  }

  async shutdown(): Promise<void> {
    for (const job of this.jobs.values()) job.stop()
    this.jobs.clear()
    this.started = false
  }
}
