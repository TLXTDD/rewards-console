import type {
  NotificationChannelDto,
  NotificationCreateInput,
  NotificationEvent,
  NotificationType,
  NotificationUpdateInput,
  RunDetailDto,
} from '@rewards-console/contracts'
import type { Db } from '../db/database'
import { parseJson } from '../db/database'
import { decryptJson, encryptJson, newId } from '../lib/crypto'
import { AppError, badRequest, notFound } from '../lib/errors'
import { nowIso } from '../lib/time'

interface ChannelRow {
  id: string
  name: string
  type: NotificationType
  enabled: number
  events_json: string
  config_enc: string
  created_at: string
  updated_at: string
}

interface ChannelConfig {
  [key: string]: string
}

const CONFIG_FIELDS: Record<NotificationType, string[]> = {
  webhook: ['url'],
  serverchan: ['sendKey'],
  pushplus: ['token'],
  telegram: ['botToken', 'chatId'],
}

const DEFAULT_EVENTS: NotificationEvent[] = ['run.partial', 'run.failed', 'run.needs_human']

const EVENT_LABELS: Record<NotificationEvent, string> = {
  'run.succeeded': '运行成功',
  'run.partial': '部分完成',
  'run.failed': '运行失败',
  'run.needs_human': '需要人工处理',
}

const STATUS_EVENT: Partial<Record<string, NotificationEvent>> = {
  succeeded: 'run.succeeded',
  partial: 'run.partial',
  failed: 'run.failed',
  needs_human: 'run.needs_human',
}

function validateConfig(type: NotificationType, raw: unknown): ChannelConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw badRequest('VALIDATION_ERROR', '请填写通知渠道配置')
  }
  const input = raw as Record<string, unknown>
  const config: ChannelConfig = {}
  for (const field of CONFIG_FIELDS[type]) {
    const value = input[field]
    if (typeof value !== 'string' || value.trim() === '') {
      throw badRequest('VALIDATION_ERROR', `通知渠道缺少配置项：${field}`)
    }
    config[field] = value.trim()
  }
  if (type === 'webhook') {
    let parsed: URL
    try {
      parsed = new URL(config.url!)
    } catch {
      throw badRequest('VALIDATION_ERROR', 'Webhook 地址不是合法 URL')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw badRequest('VALIDATION_ERROR', 'Webhook 只支持 http 或 https 地址')
    }
  }
  return config
}

export class NotificationService {
  constructor(
    private readonly db: Db,
    private readonly masterKey: Buffer,
  ) {}

  private listRows(): ChannelRow[] {
    return this.db.prepare('SELECT * FROM notification_channels ORDER BY created_at ASC, rowid ASC').all() as ChannelRow[]
  }

  private rowById(id: string): ChannelRow {
    const row = this.db.prepare('SELECT * FROM notification_channels WHERE id = ?').get(id) as ChannelRow | undefined
    if (!row) throw notFound('通知渠道不存在')
    return row
  }

  private toDto(row: ChannelRow): NotificationChannelDto {
    const config = decryptJson<ChannelConfig>(row.config_enc, this.masterKey, {})
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      enabled: row.enabled === 1,
      events: parseJson<NotificationEvent[]>(row.events_json, []),
      configuredFields: CONFIG_FIELDS[row.type].filter((field) => Boolean(config[field])),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  list(): NotificationChannelDto[] {
    return this.listRows().map((row) => this.toDto(row))
  }

  create(input: NotificationCreateInput): NotificationChannelDto {
    const type = input.type
    const config = validateConfig(type, input.config ?? {})
    const now = nowIso()
    const id = newId('ntc')
    const events = input.events ?? DEFAULT_EVENTS
    this.db
      .prepare(
        `INSERT INTO notification_channels (id, name, type, enabled, events_json, config_enc, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.name.trim(), type, input.enabled === false ? 0 : 1, JSON.stringify(events), encryptJson(config, this.masterKey), now, now)
    return this.toDto(this.rowById(id))
  }

  update(id: string, input: NotificationUpdateInput): NotificationChannelDto {
    const row = this.rowById(id)
    const type = input.type ?? row.type
    const oldConfig = decryptJson<ChannelConfig>(row.config_enc, this.masterKey, {})
    const nextRawConfig = { ...oldConfig, ...(input.config ?? {}) }
    const config = validateConfig(type, nextRawConfig)
    const events = input.events ?? parseJson<NotificationEvent[]>(row.events_json, [])
    this.db
      .prepare(
        `UPDATE notification_channels
         SET name = ?, type = ?, enabled = ?, events_json = ?, config_enc = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.name?.trim() ?? row.name,
        type,
        input.enabled === undefined ? row.enabled : input.enabled ? 1 : 0,
        JSON.stringify(events),
        encryptJson(config, this.masterKey),
        nowIso(),
        id,
      )
    return this.toDto(this.rowById(id))
  }

  delete(id: string): void {
    const result = this.db.prepare('DELETE FROM notification_channels WHERE id = ?').run(id)
    if (result.changes === 0) throw notFound('通知渠道不存在')
  }

  private async deliver(row: ChannelRow, title: string, text: string, eventName: string): Promise<void> {
    const config = decryptJson<ChannelConfig>(row.config_enc, this.masterKey, {})
    const timeout = AbortSignal.timeout(8000)
    let response: Response
    try {
      if (row.type === 'webhook') {
        response = await fetch(config.url!, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ event: eventName, title, text, timestamp: nowIso() }),
          signal: timeout,
        })
      } else if (row.type === 'serverchan') {
        response = await fetch(`https://sctapi.ftqq.com/${encodeURIComponent(config.sendKey!)}.send`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ title, desp: text }).toString(),
          signal: timeout,
        })
      } else if (row.type === 'pushplus') {
        response = await fetch('https://www.pushplus.plus/send', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token: config.token, title, content: text, template: 'markdown' }),
          signal: timeout,
        })
      } else {
        response = await fetch(`https://api.telegram.org/bot${config.botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chat_id: config.chatId, text: `${title}\n\n${text}`, disable_web_page_preview: true }),
          signal: timeout,
        })
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new AppError(502, 'NOTIFICATION_FAILED', `通知发送失败：${message.slice(0, 180)}`)
    }
    if (!response.ok) {
      const body = await response.text().catch(() => '')
      throw new AppError(
        502,
        'NOTIFICATION_FAILED',
        `通知发送失败：HTTP ${response.status}${body ? ` · ${body.replace(/\s+/g, ' ').slice(0, 120)}` : ''}`,
      )
    }
  }

  async test(id: string): Promise<void> {
    const row = this.rowById(id)
    await this.deliver(
      row,
      'Rewards Console 测试通知',
      `这是一条测试通知。渠道「${row.name}」配置可以正常发送消息。`,
      'test',
    )
  }

  async notifyRunFinished(detail: RunDetailDto): Promise<void> {
    const eventName = STATUS_EVENT[detail.run.status]
    if (!eventName) return
    const rows = this.listRows().filter((row) => {
      if (row.enabled !== 1) return false
      return parseJson<NotificationEvent[]>(row.events_json, []).includes(eventName)
    })
    if (rows.length === 0) return
    const pointsLine = detail.run.summary ?? ''
    const text = [
      `账号：${detail.run.accountName}`,
      `状态：${EVENT_LABELS[eventName]}`,
      pointsLine ? `摘要：${pointsLine}` : '',
      detail.run.error ? `原因：${detail.run.error}` : '',
      `运行：${detail.run.id}`,
    ]
      .filter(Boolean)
      .join('\n')
    const title = `Rewards Console · ${EVENT_LABELS[eventName]} · ${detail.run.accountName}`
    const results = await Promise.allSettled(rows.map((row) => this.deliver(row, title, text, eventName)))
    for (const result of results) {
      if (result.status === 'rejected') {
        console.warn('[通知] 投递失败：', result.reason instanceof Error ? result.reason.message : result.reason)
      }
    }
  }

  /** 仅供测试使用：在不暴露任何密钥的前提下，检查渠道会收到哪些事件。 */
  static configuredFieldsFor(type: NotificationType): string[] {
    return [...CONFIG_FIELDS[type]]
  }
}
