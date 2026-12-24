import type { AccountTaskSetting, TaskCatalogItem, TaskConfig } from '@rewards-console/contracts'
import { serverT } from '../i18n'
import type { Db } from '../db/database'
import { parseJson } from '../db/database'
import { badRequest, notFound } from '../lib/errors'
import { nowIso } from '../lib/time'
import { applyTaskConfig, getTaskMeta, listTaskMeta } from '../tasks/catalog'

interface AccountTaskRow {
  account_id: string
  task_id: string
  enabled: number
  config_json: string
  updated_at: string
}

function normalizeStoredConfig(taskId: string, raw: TaskConfig): TaskConfig {
  try {
    return applyTaskConfig(taskId, raw)
  } catch {
    const meta = getTaskMeta(taskId)
    return { ...meta.defaultConfig }
  }
}

export function getAccountTaskSettings(db: Db, accountId: string): AccountTaskSetting[] {
  const rows = db.prepare('SELECT * FROM account_tasks WHERE account_id = ?').all(accountId) as AccountTaskRow[]
  const rowByTask = new Map(rows.map((row) => [row.task_id, row]))
  return listTaskMeta().map((task) => {
    const row = rowByTask.get(task.id)
    return {
      accountId,
      taskId: task.id,
      enabled: row ? row.enabled === 1 : task.defaultEnabled,
      config: row ? normalizeStoredConfig(task.id, parseJson<TaskConfig>(row.config_json, {})) : { ...task.defaultConfig },
    }
  })
}

/**
 * 任务目录新增任务时，为已有账号补上缺失的任务行（已存在的不覆盖）。
 * 否则新任务虽然会出现在目录里，却不会进入「已启用任务」查询。
 */
export function ensureAccountTaskDefaults(db: Db): void {
  const accounts = db.prepare('SELECT id FROM accounts').all() as { id: string }[]
  const insert = db.prepare(
    `INSERT INTO account_tasks (account_id, task_id, enabled, config_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(account_id, task_id) DO NOTHING`,
  )
  const now = nowIso()
  for (const account of accounts) {
    for (const task of listTaskMeta()) {
      insert.run(account.id, task.id, task.defaultEnabled ? 1 : 0, JSON.stringify(task.defaultConfig), now)
    }
  }
}

export function getTaskCatalog(db: Db): TaskCatalogItem[] {
  const accounts = db.prepare('SELECT id FROM accounts ORDER BY created_at ASC, rowid ASC').all() as { id: string }[]
  const settings = accounts.map((account) => getAccountTaskSettings(db, account.id))
  return listTaskMeta().map((task, index) => ({
    ...task,
    accountSettings: accounts.map((account, accountIndex) => settings[accountIndex]![index]!),
  }))
}

export function updateAccountTask(
  db: Db,
  accountId: string,
  taskId: string,
  input: { enabled?: boolean; config?: Record<string, unknown> },
): AccountTaskSetting {
  const account = db.prepare('SELECT id FROM accounts WHERE id = ?').get(accountId)
  if (!account) throw notFound(serverT('账号不存在或已被删除', 'Account does not exist or has been deleted'))
  const meta = getTaskMeta(taskId)
  const existing = db
    .prepare('SELECT * FROM account_tasks WHERE account_id = ? AND task_id = ?')
    .get(accountId, taskId) as AccountTaskRow | undefined
  const currentConfig = existing
    ? normalizeStoredConfig(taskId, parseJson<TaskConfig>(existing.config_json, {}))
    : { ...meta.defaultConfig }
  const currentEnabled = existing ? existing.enabled === 1 : meta.defaultEnabled
  const nextConfig = applyTaskConfig(taskId, currentConfig, input.config ?? {})
  const nextEnabled = input.enabled ?? currentEnabled
  db.prepare(
    `INSERT INTO account_tasks (account_id, task_id, enabled, config_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(account_id, task_id) DO UPDATE SET
       enabled = excluded.enabled,
       config_json = excluded.config_json,
       updated_at = excluded.updated_at`,
  ).run(accountId, taskId, nextEnabled ? 1 : 0, JSON.stringify(nextConfig), nowIso())
  return { accountId, taskId, enabled: nextEnabled, config: nextConfig }
}

/** 按任务目录顺序返回已启用的任务 id；未知 id 会被忽略。 */
export function getEnabledTaskIds(db: Db, accountId: string): string[] {
  const rows = db.prepare('SELECT task_id FROM account_tasks WHERE account_id = ? AND enabled = 1').all(accountId) as {
    task_id: string
  }[]
  const enabled = new Set(rows.map((row) => row.task_id))
  return listTaskMeta()
    .map((task) => task.id)
    .filter((taskId) => enabled.has(taskId))
}

export function assertKnownTaskIds(taskIds: string[]): string[] {
  const known = new Set(listTaskMeta().map((task) => task.id))
  for (const taskId of taskIds) {
    if (!known.has(taskId)) {
      throw badRequest('UNKNOWN_TASK', serverT(`未知任务：${taskId}`, `Unknown task: ${taskId}`))
    }
  }
      // 保持任务目录顺序，并去除重复项。
  const wanted = new Set(taskIds)
  return listTaskMeta()
    .map((task) => task.id)
    .filter((taskId) => wanted.has(taskId))
}
