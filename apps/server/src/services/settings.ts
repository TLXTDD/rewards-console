import type { AppMode, SettingsUpdateInput } from '@rewards-console/contracts'
import type { Db } from '../db/database'
import { conflict, badRequest } from '../lib/errors'
import { isValidTimezone, nowIso } from '../lib/time'

export interface AppSettings {
  mode: AppMode
  timezone: string
  maxConcurrency: number
}

const DEFAULTS: AppSettings = {
  mode: 'demo',
  timezone: 'Asia/Shanghai',
  maxConcurrency: 1,
}

export class SettingsService {
  constructor(private readonly db: Db) {}

  private readRaw(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined
    return row?.value
  }

  private write(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(key, value)
  }

  get(): AppSettings {
    let mode: AppMode = DEFAULTS.mode
    const modeRaw = this.readRaw('mode')
    if (modeRaw === 'demo' || modeRaw === 'live') mode = modeRaw

    let timezone = DEFAULTS.timezone
    const tzRaw = this.readRaw('timezone')
    if (tzRaw && isValidTimezone(tzRaw)) timezone = tzRaw

    let maxConcurrency = DEFAULTS.maxConcurrency
    const concurrencyRaw = this.readRaw('maxConcurrency')
    if (concurrencyRaw) {
      const parsed = Number(concurrencyRaw)
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 4) maxConcurrency = parsed
    }
    return { mode, timezone, maxConcurrency }
  }

  update(input: SettingsUpdateInput): AppSettings {
    const current = this.get()

    if (input.timezone !== undefined && !isValidTimezone(input.timezone)) {
      throw badRequest('INVALID_TIMEZONE', '请输入合法的 IANA 时区，例如 Asia/Shanghai')
    }

    const changingMode = input.mode !== undefined && input.mode !== current.mode
    if (changingMode) {
      const active = (
        this.db.prepare("SELECT COUNT(*) AS count FROM runs WHERE status IN ('queued','running')").get() as {
          count: number
        }
      ).count
      if (active > 0) {
        throw conflict('RUNS_ACTIVE', '还有运行中的任务，请等待结束或取消后再切换模式')
      }
    }

    const next: AppSettings = {
      mode: input.mode ?? current.mode,
      timezone: input.timezone ?? current.timezone,
      maxConcurrency: input.maxConcurrency ?? current.maxConcurrency,
    }

    const update = this.db.transaction(() => {
      this.write('mode', next.mode)
      this.write('timezone', next.timezone)
      this.write('maxConcurrency', String(next.maxConcurrency))
      if (changingMode) {
        // 演示会话与真实浏览器 profile 不能混用。
        this.db
          .prepare(
            `UPDATE accounts
             SET session_state = 'unlinked',
                 session_message = ?,
                 session_checked_at = NULL,
                 updated_at = ?
             WHERE session_state <> 'unlinked' OR session_message <> ''`,
          )
          .run(
            next.mode === 'live'
              ? '已切换到真实模式，请在 Chromium 浏览器中重新登录账号'
              : '已切换到演示模式，请重新连接演示会话',
            nowIso(),
          )
      }
    })
    update()
    return next
  }
}
