import { APP_LANGUAGES, type AppLanguage, type SettingsUpdateInput } from '@rewards-console/contracts'
import type { Db } from '../db/database'
import { serverT, setServerLanguage } from '../i18n'
import { badRequest } from '../lib/errors'
import { isValidTimezone } from '../lib/time'

export interface AppSettings {
  language: AppLanguage
  timezone: string
  maxConcurrency: number
}

const DEFAULTS: AppSettings = {
  language: 'zh-CN',
  timezone: 'Asia/Shanghai',
  maxConcurrency: 1,
}

export class SettingsService {
  constructor(private readonly db: Db) {
    // 旧版「演示/真实模式」开关已移除；启动时顺手清理遗留的 mode 键。
    this.db.prepare("DELETE FROM app_settings WHERE key = 'mode'").run()
    setServerLanguage(this.get().language)
  }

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
    let language: AppLanguage = DEFAULTS.language
    const languageRaw = this.readRaw('language')
    if (languageRaw && (APP_LANGUAGES as readonly string[]).includes(languageRaw)) {
      language = languageRaw as AppLanguage
    }

    let timezone = DEFAULTS.timezone
    const tzRaw = this.readRaw('timezone')
    if (tzRaw && isValidTimezone(tzRaw)) timezone = tzRaw

    let maxConcurrency = DEFAULTS.maxConcurrency
    const concurrencyRaw = this.readRaw('maxConcurrency')
    if (concurrencyRaw) {
      const parsed = Number(concurrencyRaw)
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 4) maxConcurrency = parsed
    }
    return { language, timezone, maxConcurrency }
  }

  update(input: SettingsUpdateInput): AppSettings {
    const current = this.get()

    if (input.timezone !== undefined && !isValidTimezone(input.timezone)) {
      throw badRequest(
        'INVALID_TIMEZONE',
        serverT('请输入合法的 IANA 时区，例如 Asia/Shanghai', 'Enter a valid IANA timezone, e.g. Asia/Shanghai'),
      )
    }

    const next: AppSettings = {
      language: input.language ?? current.language,
      timezone: input.timezone ?? current.timezone,
      maxConcurrency: input.maxConcurrency ?? current.maxConcurrency,
    }

    const update = this.db.transaction(() => {
      this.write('language', next.language)
      this.write('timezone', next.timezone)
      this.write('maxConcurrency', String(next.maxConcurrency))
      // 旧版本可能留下 mode 设置；现在只保留浏览器真实执行，清理掉这个键。
      this.db.prepare("DELETE FROM app_settings WHERE key = 'mode'").run()
    })
    update()
    setServerLanguage(next.language)
    return next
  }
}
