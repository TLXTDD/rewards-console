import type {
  AccountCreateInput,
  AccountDto,
  AccountUpdateInput,
  SessionState,
  TaskConfig,
} from '@rewards-console/contracts'
import { serverT } from '../i18n'
import type { Db } from '../db/database'
import { parseJson } from '../db/database'
import { decryptSecret, encryptSecret, newId } from '../lib/crypto'
import { AppError, badRequest, conflict, notFound } from '../lib/errors'
import { isValidTimezone, nowIso } from '../lib/time'
import { listTaskMeta } from '../tasks/catalog'

export interface AccountRow {
  id: string
  name: string
  email: string
  locale: string
  timezone: string
  enabled: number
  password_enc: string | null
  totp_secret_enc: string | null
  notes: string
  session_state: SessionState
  session_message: string
  session_checked_at: string | null
  last_run_at: string | null
  points: number
  lifetime_points: number
  points_updated_at: string | null
  created_at: string
  updated_at: string
}

interface AccountWithCountRow extends AccountRow {
  enabled_task_count: number
}

type SqlValue = string | number | null

export interface AccountSecrets {
  password?: string
  totpSecret?: string
}

export class AccountsService {
  constructor(
    private readonly db: Db,
    private readonly masterKey: Buffer,
  ) {}

  private initializeTasks(accountId: string, now: string): void {
    const stmt = this.db.prepare(
      `INSERT INTO account_tasks (account_id, task_id, enabled, config_json, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    for (const task of listTaskMeta()) {
      stmt.run(accountId, task.id, task.defaultEnabled ? 1 : 0, JSON.stringify(task.defaultConfig), now)
    }
  }

  private countEnabled(accountId: string): number {
    return (
      this.db
        .prepare('SELECT COUNT(*) AS count FROM account_tasks WHERE account_id = ? AND enabled = 1')
        .get(accountId) as { count: number }
    ).count
  }

  toDto(row: AccountRow, enabledTaskCount?: number): AccountDto {
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      locale: row.locale,
      timezone: row.timezone,
      enabled: row.enabled === 1,
      notes: row.notes,
      sessionState: row.session_state,
      sessionMessage: row.session_message,
      sessionCheckedAt: row.session_checked_at,
      lastRunAt: row.last_run_at,
      points: row.points,
      lifetimePoints: row.lifetime_points,
      pointsUpdatedAt: row.points_updated_at,
      hasPassword: Boolean(row.password_enc),
      hasTotp: Boolean(row.totp_secret_enc),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      enabledTaskCount: enabledTaskCount ?? this.countEnabled(row.id),
    }
  }

  listRows(): AccountRow[] {
    return this.db.prepare('SELECT * FROM accounts ORDER BY created_at ASC, rowid ASC').all() as AccountRow[]
  }

  listDtos(): AccountDto[] {
    const rows = this.db
      .prepare(
        `SELECT a.*, (SELECT COUNT(*) FROM account_tasks t WHERE t.account_id = a.id AND t.enabled = 1) AS enabled_task_count
         FROM accounts a ORDER BY a.created_at ASC, a.rowid ASC`,
      )
      .all() as AccountWithCountRow[]
    return rows.map((row) => this.toDto(row, row.enabled_task_count))
  }

  getRow(id: string): AccountRow | undefined {
    return this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as AccountRow | undefined
  }

  requireRow(id: string): AccountRow {
    const row = this.getRow(id)
    if (!row) throw notFound(serverT('账号不存在或已被删除', 'Account does not exist or has been deleted'))
    return row
  }

  getDto(id: string): AccountDto {
    return this.toDto(this.requireRow(id))
  }

  private assertTimezone(timezone: string): void {
    if (!isValidTimezone(timezone)) {
      throw badRequest(
        'INVALID_TIMEZONE',
        serverT('请输入合法的 IANA 时区，例如 Asia/Shanghai', 'Enter a valid IANA time zone, e.g. Asia/Shanghai'),
      )
    }
  }

  private assertEmailAvailable(email: string, excludeId?: string): void {
    const existing = this.db
      .prepare('SELECT id FROM accounts WHERE email = ? COLLATE NOCASE')
      .get(email) as { id: string } | undefined
    if (existing && existing.id !== excludeId) {
      throw conflict('ACCOUNT_EMAIL_EXISTS', serverT('已经存在使用这个邮箱的账号', 'An account with this email already exists'))
    }
  }

  create(input: AccountCreateInput, fallbackTimezone: string): AccountDto {
    const timezone = input.timezone?.trim() || fallbackTimezone
    this.assertTimezone(timezone)
    this.assertEmailAvailable(input.email)
    const now = nowIso()
    const id = newId('acc')
    const passwordEnc = input.password ? encryptSecret(input.password, this.masterKey) : null
    const totpEnc = input.totpSecret?.trim() ? encryptSecret(input.totpSecret.trim(), this.masterKey) : null
    const insertAccount = this.db.prepare(
      `INSERT INTO accounts
        (id, name, email, locale, timezone, enabled, password_enc, totp_secret_enc, notes,
         session_state, session_message, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unlinked', '', ?, ?)`,
    )
    const create = this.db.transaction(() => {
      insertAccount.run(
        id,
        input.name.trim(),
        input.email.trim(),
        input.locale?.trim() || 'zh-CN',
        timezone,
        input.enabled === false ? 0 : 1,
        passwordEnc,
        totpEnc,
        input.notes?.trim() ?? '',
        now,
        now,
      )
      this.initializeTasks(id, now)
    })
    create()
    return this.getDto(id)
  }

  update(id: string, input: AccountUpdateInput): AccountDto {
    this.requireRow(id)
    if (input.email !== undefined) this.assertEmailAvailable(input.email, id)
    if (input.timezone !== undefined) this.assertTimezone(input.timezone)
    if (input.name !== undefined && input.name.trim() === '') {
      throw badRequest('VALIDATION_ERROR', serverT('账号名称不能为空', 'Account name cannot be empty'))
    }
    const sets: string[] = []
    const values: SqlValue[] = []
    const add = (column: string, value: SqlValue) => {
      sets.push(`${column} = ?`)
      values.push(value)
    }
    if (input.name !== undefined) add('name', input.name.trim())
    if (input.email !== undefined) add('email', input.email.trim())
    if (input.locale !== undefined) add('locale', input.locale.trim())
    if (input.timezone !== undefined) add('timezone', input.timezone.trim())
    if (input.enabled !== undefined) add('enabled', input.enabled ? 1 : 0)
    if (input.notes !== undefined) add('notes', input.notes.trim())
    if (input.password !== undefined && input.password !== '') {
      add('password_enc', encryptSecret(input.password, this.masterKey))
    }
    if (input.totpSecret !== undefined && input.totpSecret.trim() !== '') {
      add('totp_secret_enc', encryptSecret(input.totpSecret.trim(), this.masterKey))
    }
    add('updated_at', nowIso())
    values.push(id)
    this.db.prepare(`UPDATE accounts SET ${sets.join(', ')} WHERE id = ?`).run(...values)
    return this.getDto(id)
  }

  delete(id: string): void {
    this.requireRow(id)
    const active = this.db
      .prepare("SELECT id FROM runs WHERE account_id = ? AND status IN ('queued','running') LIMIT 1")
      .get(id) as { id: string } | undefined
    if (active) {
      throw conflict(
        'ACCOUNT_HAS_ACTIVE_RUN',
        serverT('这个账号还有运行中的任务，请先取消或等待结束再删除', 'This account still has active runs; cancel them or wait for them to finish before deleting'),
      )
    }
    const remove = this.db.transaction(() => {
      this.db.prepare('DELETE FROM accounts WHERE id = ?').run(id)
      const schedules = this.db.prepare('SELECT id, account_ids_json FROM schedules').all() as {
        id: string
        account_ids_json: string
      }[]
      for (const schedule of schedules) {
        const ids = parseJson<string[]>(schedule.account_ids_json, [])
        if (!ids.includes(id)) continue
        this.db
          .prepare('UPDATE schedules SET account_ids_json = ?, updated_at = ? WHERE id = ?')
          .run(JSON.stringify(ids.filter((candidate) => candidate !== id)), nowIso(), schedule.id)
      }
    })
    remove()
  }

  setSessionState(
    id: string,
    state: SessionState,
    message: string,
    options: { checkedNow?: boolean; touchUpdated?: boolean } = {},
  ): AccountDto {
    this.requireRow(id)
    const now = nowIso()
    const checked = options.checkedNow ? now : null
    this.db
      .prepare(
        `UPDATE accounts
         SET session_state = ?, session_message = ?, session_checked_at = COALESCE(?, session_checked_at),
             updated_at = ?
         WHERE id = ?`,
      )
      .run(state, message, checked, options.touchUpdated === false ? this.requireRow(id).updated_at : now, id)
    return this.getDto(id)
  }

  disconnect(id: string): AccountDto {
    this.requireRow(id)
    this.db
      .prepare(
        `UPDATE accounts
         SET session_state = 'unlinked', session_message = '', session_checked_at = NULL, updated_at = ?
         WHERE id = ?`,
      )
      .run(nowIso(), id)
    return this.getDto(id)
  }

  updatePoints(id: string, points: number, lifetimePoints: number): void {
    this.db
      .prepare('UPDATE accounts SET points = ?, lifetime_points = ?, points_updated_at = ? WHERE id = ?')
      .run(Math.max(0, Math.round(points)), Math.max(0, Math.round(lifetimePoints)), nowIso(), id)
  }

  addPoints(id: string, earned: number): { points: number; lifetimePoints: number } {
    const row = this.requireRow(id)
    const delta = Math.max(0, Math.round(earned))
    const points = row.points + delta
    const lifetimePoints = row.lifetime_points + delta
    this.updatePoints(id, points, lifetimePoints)
    return { points, lifetimePoints }
  }

  getSecrets(id: string): AccountSecrets {
    const row = this.requireRow(id)
    const secrets: AccountSecrets = {}
    if (row.password_enc) {
      try {
        secrets.password = decryptSecret(row.password_enc, this.masterKey)
      } catch {
        throw new AppError(
          500,
          'VAULT_ERROR',
          serverT('无法解密账号密码，请重新保存该账号的密码', "Unable to decrypt the account password; save this account's password again"),
        )
      }
    }
    if (row.totp_secret_enc) {
      try {
        secrets.totpSecret = decryptSecret(row.totp_secret_enc, this.masterKey)
      } catch {
        throw new AppError(
          500,
          'VAULT_ERROR',
          serverT('无法解密 TOTP 密钥，请重新保存该账号的 TOTP 密钥', "Unable to decrypt the TOTP secret; save this account's TOTP secret again"),
        )
      }
    }
    return secrets
  }

/** 任务配置不是机密，但仍要对损坏的 JSON 做防御性解析。 */
  getTaskConfig(accountId: string, taskId: string): TaskConfig | null {
    const row = this.db
      .prepare('SELECT config_json FROM account_tasks WHERE account_id = ? AND task_id = ?')
      .get(accountId, taskId) as { config_json: string } | undefined
    if (!row) return null
    return parseJson<TaskConfig>(row.config_json, {})
  }
}
