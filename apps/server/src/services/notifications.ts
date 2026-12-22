import { createHmac } from 'node:crypto'
import nodemailer from 'nodemailer'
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

type FieldKind = 'text' | 'url' | 'email' | 'emails' | 'port'

interface FieldSpec {
  key: string
  kind?: FieldKind
  /** 可选字段留空时不保存；其它字段必须填写。 */
  required?: boolean
}

const CONFIG_FIELDS: Record<NotificationType, FieldSpec[]> = {
  serverchan: [{ key: 'sendKey' }],
  pushplus: [{ key: 'token' }],
  wecom: [{ key: 'webhookUrl', kind: 'url' }],
  dingtalk: [{ key: 'webhookUrl', kind: 'url' }, { key: 'secret', required: false }],
  feishu: [{ key: 'webhookUrl', kind: 'url' }, { key: 'secret', required: false }],
  bark: [{ key: 'key' }, { key: 'serverUrl', kind: 'url', required: false }],
  ntfy: [
    { key: 'topic' },
    { key: 'serverUrl', kind: 'url', required: false },
    { key: 'token', required: false },
  ],
  gotify: [{ key: 'serverUrl', kind: 'url' }, { key: 'appToken' }],
  pushdeer: [{ key: 'pushkey' }, { key: 'serverUrl', kind: 'url', required: false }],
  telegram: [{ key: 'botToken' }, { key: 'chatId' }],
  discord: [{ key: 'webhookUrl', kind: 'url' }],
  slack: [{ key: 'webhookUrl', kind: 'url' }],
  email: [
    { key: 'host' },
    { key: 'port', kind: 'port' },
    { key: 'user' },
    { key: 'pass' },
    { key: 'from', kind: 'email' },
    { key: 'to', kind: 'emails' },
  ],
  webhook: [{ key: 'url', kind: 'url' }],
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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function validateConfig(type: NotificationType, raw: unknown): ChannelConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw badRequest('VALIDATION_ERROR', '请填写通知渠道配置')
  }
  const input = raw as Record<string, unknown>
  const config: ChannelConfig = {}
  for (const field of CONFIG_FIELDS[type]) {
    const rawValue = input[field.key]
    const value = typeof rawValue === 'string' ? rawValue.trim() : ''
    if (value === '') {
      if (field.required !== false) {
        throw badRequest('VALIDATION_ERROR', `通知渠道缺少配置项：${field.key}`)
      }
      continue
    }
    if (field.kind === 'url') {
      let parsed: URL
      try {
        parsed = new URL(value)
      } catch {
        throw badRequest('VALIDATION_ERROR', `「${field.key}」不是合法 URL`)
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw badRequest('VALIDATION_ERROR', `「${field.key}」只支持 http 或 https 地址`)
      }
    } else if (field.kind === 'email' && !EMAIL_RE.test(value)) {
      throw badRequest('VALIDATION_ERROR', `「${field.key}」不是合法邮箱地址`)
    } else if (field.kind === 'emails') {
      const addresses = value.split(/[,;，；\s]+/).filter(Boolean)
      if (addresses.length === 0 || addresses.some((address) => !EMAIL_RE.test(address))) {
        throw badRequest('VALIDATION_ERROR', `「${field.key}」需要填写一个或多个合法邮箱地址`)
      }
    } else if (field.kind === 'port') {
      const port = Number(value)
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw badRequest('VALIDATION_ERROR', `「${field.key}」需要是 1–65535 的端口号`)
      }
    }
    config[field.key] = value
  }
  return config
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

function postJson(url: string, body: unknown, headers: Record<string, string>, signal: AbortSignal): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal,
  })
}

function formatText(title: string, text: string): string {
  return `${title}\n\n${text}`
}

function defaultServerUrl(raw: string | undefined, fallback: string): string {
  return (raw?.trim() || fallback).replace(/\/+$/, '')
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
      configuredFields: CONFIG_FIELDS[row.type].map((field) => field.key).filter((field) => Boolean(config[field])),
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
    // 更换渠道类型时不沿用旧类型的配置，避免同名 key（如 token）被错误带入新渠道。
    const baseConfig = type === row.type ? oldConfig : {}
    const nextRawConfig = { ...baseConfig, ...(input.config ?? {}) }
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

  private async deliverEmail(config: ChannelConfig, title: string, text: string): Promise<void> {
    const port = Number(config.port)
    const transport = nodemailer.createTransport({
      host: config.host,
      port,
      secure: port === 465,
      auth: { user: config.user, pass: config.pass },
      connectionTimeout: 8_000,
      greetingTimeout: 8_000,
      socketTimeout: 12_000,
    })
    try {
      await transport.sendMail({
        from: config.from,
        to: config.to,
        subject: title,
        text,
      })
    } finally {
      transport.close()
    }
  }

  private async sendHttp(
    type: Exclude<NotificationType, 'email'>,
    config: ChannelConfig,
    title: string,
    text: string,
    eventName: string,
    timeout: AbortSignal,
  ): Promise<{ response: Response; label: string; check?: (json: any) => boolean }> {
    const plain = formatText(title, text)
    switch (type) {
      case 'webhook':
        return {
          response: await postJson(config.url!, { event: eventName, title, text, timestamp: nowIso() }, {}, timeout),
          label: 'Webhook',
        }
      case 'serverchan':
        return {
          response: await fetch(`https://sctapi.ftqq.com/${encodeURIComponent(config.sendKey!)}.send`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ title, desp: text }).toString(),
            signal: timeout,
          }),
          label: 'Server酱',
          check: (json) => json.code === undefined || json.code === 0,
        }
      case 'pushplus':
        return {
          response: await postJson('https://www.pushplus.plus/send', { token: config.token, title, content: text, template: 'markdown' }, {}, timeout),
          label: 'PushPlus',
          check: (json) => json.code === undefined || json.code === 200,
        }
      case 'wecom':
        return {
          response: await postJson(
            config.webhookUrl!,
            { msgtype: 'markdown', markdown: { content: clip(`### ${title}\n\n${text}`, 4000) } },
            {},
            timeout,
          ),
          label: '企业微信机器人',
          check: (json) => json.errcode === undefined || json.errcode === 0,
        }
      case 'dingtalk': {
        let url = config.webhookUrl!
        if (config.secret) {
          const timestamp = Date.now()
          const sign = createHmac('sha256', config.secret).update(`${timestamp}\n${config.secret}`).digest('base64')
          url += `${url.includes('?') ? '&' : '?'}timestamp=${timestamp}&sign=${encodeURIComponent(sign)}`
        }
        return {
          response: await postJson(
            url,
            { msgtype: 'markdown', markdown: { title: clip(title, 60), text: clip(plain, 4500) } },
            {},
            timeout,
          ),
          label: '钉钉机器人',
          check: (json) => json.errcode === undefined || json.errcode === 0,
        }
      }
      case 'feishu': {
        const body: Record<string, unknown> = { msg_type: 'text', content: { text: clip(plain, 4000) } }
        if (config.secret) {
          const timestamp = String(Math.floor(Date.now() / 1000))
          body.timestamp = timestamp
          body.sign = createHmac('sha256', `${timestamp}\n${config.secret}`).update('').digest('base64')
        }
        return {
          response: await postJson(config.webhookUrl!, body, {}, timeout),
          label: '飞书机器人',
          check: (json) => {
            const code = json.code ?? json.StatusCode
            return code === undefined || code === 0
          },
        }
      }
      case 'bark': {
        const base = defaultServerUrl(config.serverUrl, 'https://api.day.app')
        return {
          response: await postJson(`${base}/push`, { device_key: config.key, title, body: text, group: 'Rewards Console' }, {}, timeout),
          label: 'Bark',
          check: (json) => json.code === undefined || json.code === 200,
        }
      }
      case 'ntfy': {
        const base = defaultServerUrl(config.serverUrl, 'https://ntfy.sh')
        const headers: Record<string, string> = config.token ? { authorization: `Bearer ${config.token}` } : {}
        return {
          response: await postJson(base, { topic: config.topic, title, message: text }, headers, timeout),
          label: 'ntfy',
        }
      }
      case 'gotify': {
        const base = config.serverUrl!.replace(/\/+$/, '')
        return {
          response: await postJson(`${base}/message?token=${encodeURIComponent(config.appToken!)}`, { title, message: text, priority: 5 }, {}, timeout),
          label: 'Gotify',
        }
      }
      case 'pushdeer': {
        const base = defaultServerUrl(config.serverUrl, 'https://api2.pushdeer.com')
        return {
          response: await postJson(`${base}/message/push`, { pushkey: config.pushkey, text: title, desp: text, type: 'markdown' }, {}, timeout),
          label: 'PushDeer',
          check: (json) => json.code === undefined || json.code === 0,
        }
      }
      case 'telegram':
        return {
          response: await postJson(
            `https://api.telegram.org/bot${config.botToken}/sendMessage`,
            { chat_id: config.chatId, text: plain, disable_web_page_preview: true },
            {},
            timeout,
          ),
          label: 'Telegram',
          check: (json) => json.ok !== false,
        }
      case 'discord':
        return {
          response: await postJson(
            config.webhookUrl!,
            { content: clip(plain, 1900), username: 'Rewards Console', allowed_mentions: { parse: [] } },
            {},
            timeout,
          ),
          label: 'Discord',
        }
      case 'slack':
        return {
          response: await postJson(config.webhookUrl!, { text: clip(`*${title}*\n${text}`, 3500) }, {}, timeout),
          label: 'Slack',
        }
    }
  }

  private async deliver(row: ChannelRow, title: string, text: string, eventName: string): Promise<void> {
    const config = decryptJson<ChannelConfig>(row.config_enc, this.masterKey, {})
    const timeout = AbortSignal.timeout(row.type === 'email' ? 15_000 : 8_000)
    try {
      if (row.type === 'email') {
        await this.deliverEmail(config, title, text)
        return
      }
      const { response, label, check } = await this.sendHttp(row.type, config, title, text, eventName, timeout)
      if (!response.ok) {
        const body = await response.text().catch(() => '')
        throw new AppError(
          502,
          'NOTIFICATION_FAILED',
          `${label} 发送失败：HTTP ${response.status}${body ? ` · ${body.replace(/\s+/g, ' ').slice(0, 120)}` : ''}`,
        )
      }
      if (check) {
        const raw = await response.text().catch(() => '')
        let json: unknown
        try {
          json = JSON.parse(raw)
        } catch {
          json = null
        }
        if (json && typeof json === 'object' && !check(json)) {
          throw new AppError(
            502,
            'NOTIFICATION_FAILED',
            `${label} 返回失败：${JSON.stringify(json).replace(/\s+/g, ' ').slice(0, 160)}`,
          )
        }
      }
    } catch (error) {
      if (error instanceof AppError) throw error
      const message = error instanceof Error ? error.message : String(error)
      throw new AppError(502, 'NOTIFICATION_FAILED', `通知发送失败：${message.slice(0, 180)}`)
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
    const text = [
      `账号：${detail.run.accountName}`,
      `状态：${EVENT_LABELS[eventName]}`,
      detail.run.summary ? `摘要：${detail.run.summary}` : '',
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
    return CONFIG_FIELDS[type].map((field) => field.key)
  }
}
