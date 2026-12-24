import { createHmac } from 'node:crypto'
import nodemailer from 'nodemailer'
import type {
  NotificationChannelDto,
  NotificationCreateInput,
  NotificationEvent,
  NotificationType,
  NotificationUpdateInput,
  RunDetailDto,
  RunStatus,
} from '@rewards-console/contracts'
import { accountCount, serverT } from '../i18n'
import type { Db } from '../db/database'
import { parseJson } from '../db/database'
import { decryptJson, encryptJson, newId } from '../lib/crypto'
import { AppError, badRequest, notFound } from '../lib/errors'
import { runStatusLabel } from '../lib/labels'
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

/** 事件标签按生成当刻的语言返回，避免语言切换后仍沿用模块加载时的文案。 */
function eventLabel(event: NotificationEvent): string {
  switch (event) {
    case 'run.succeeded':
      return serverT('运行成功', 'Succeeded')
    case 'run.partial':
      return serverT('部分完成', 'Partially completed')
    case 'run.failed':
      return serverT('运行失败', 'Failed')
    case 'run.needs_human':
      return serverT('需要人工处理', 'Needs attention')
  }
  return event
}

const STATUS_EVENT: Partial<Record<string, NotificationEvent>> = {
  succeeded: 'run.succeeded',
  partial: 'run.partial',
  failed: 'run.failed',
  needs_human: 'run.needs_human',
}

interface RunBatchRow {
  id: string
  source: 'manual' | 'schedule'
  schedule_id: string | null
  name: string
  created_at: string
  completed_at: string | null
  notified_at: string | null
}

interface BatchRunRow {
  id: string
  account_name: string
  status: RunStatus
  summary: string | null
  error: string | null
}

interface BatchSkippedRow {
  account_id: string
  account_name: string | null
  status: 'skipped' | 'cancelled'
  reason: string | null
  run_at: string
}

function batchEvents(runs: BatchRunRow[]): Set<NotificationEvent> {
  const events = new Set<NotificationEvent>()
  for (const run of runs) {
    const event: NotificationEvent | undefined =
      run.status === 'interrupted' ? 'run.failed' : STATUS_EVENT[run.status]
    if (event) events.add(event)
  }
  return events
}

function overallBatchEvent(events: Set<NotificationEvent>, runs: BatchRunRow[]): NotificationEvent | null {
  if (events.size === 0) return null
  if (events.size === 1) return [...events][0] ?? null
  const hasSuccess = runs.some((run) => run.status === 'succeeded' || run.status === 'partial')
  if (hasSuccess) return 'run.partial'
  if (events.has('run.needs_human')) return 'run.needs_human'
  return 'run.failed'
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function validateConfig(type: NotificationType, raw: unknown): ChannelConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw badRequest('VALIDATION_ERROR', serverT('请填写通知渠道配置', 'Please provide the notification channel configuration'))
  }
  const input = raw as Record<string, unknown>
  const config: ChannelConfig = {}
  for (const field of CONFIG_FIELDS[type]) {
    const rawValue = input[field.key]
    const value = typeof rawValue === 'string' ? rawValue.trim() : ''
    if (value === '') {
      if (field.required !== false) {
        throw badRequest(
          'VALIDATION_ERROR',
          serverT(`通知渠道缺少配置项：${field.key}`, `Missing notification channel config field: ${field.key}`),
        )
      }
      continue
    }
    if (field.kind === 'url') {
      let parsed: URL
      try {
        parsed = new URL(value)
      } catch {
        throw badRequest('VALIDATION_ERROR', serverT(`「${field.key}」不是合法 URL`, `"${field.key}" is not a valid URL`))
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw badRequest(
          'VALIDATION_ERROR',
          serverT(`「${field.key}」只支持 http 或 https 地址`, `"${field.key}" only supports http or https URLs`),
        )
      }
    } else if (field.kind === 'email' && !EMAIL_RE.test(value)) {
      throw badRequest(
        'VALIDATION_ERROR',
        serverT(`「${field.key}」不是合法邮箱地址`, `"${field.key}" is not a valid email address`),
      )
    } else if (field.kind === 'emails') {
      const addresses = value.split(/[,;，；\s]+/).filter(Boolean)
      if (addresses.length === 0 || addresses.some((address) => !EMAIL_RE.test(address))) {
        throw badRequest(
          'VALIDATION_ERROR',
          serverT(`「${field.key}」需要填写一个或多个合法邮箱地址`, `"${field.key}" requires one or more valid email addresses`),
        )
      }
    } else if (field.kind === 'port') {
      const port = Number(value)
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw badRequest(
          'VALIDATION_ERROR',
          serverT(`「${field.key}」需要是 1–65535 的端口号`, `"${field.key}" must be a port number between 1 and 65535`),
        )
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
    if (!row) throw notFound(serverT('通知渠道不存在', 'Notification channel not found'))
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
    if (result.changes === 0) throw notFound(serverT('通知渠道不存在', 'Notification channel not found'))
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
          label: serverT('Server酱', 'ServerChan'),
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
          label: serverT('企业微信机器人', 'WeCom bot'),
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
          label: serverT('钉钉机器人', 'DingTalk bot'),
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
          label: serverT('飞书机器人', 'Feishu bot'),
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
          serverT(
            `${label} 发送失败：HTTP ${response.status}${body ? ` · ${body.replace(/\s+/g, ' ').slice(0, 120)}` : ''}`,
            `${label} send failed: HTTP ${response.status}${body ? ` · ${body.replace(/\s+/g, ' ').slice(0, 120)}` : ''}`,
          ),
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
            serverT(
              `${label} 返回失败：${JSON.stringify(json).replace(/\s+/g, ' ').slice(0, 160)}`,
              `${label} returned an error: ${JSON.stringify(json).replace(/\s+/g, ' ').slice(0, 160)}`,
            ),
          )
        }
      }
    } catch (error) {
      if (error instanceof AppError) throw error
      const message = error instanceof Error ? error.message : String(error)
      throw new AppError(
        502,
        'NOTIFICATION_FAILED',
        serverT(`通知发送失败：${message.slice(0, 180)}`, `Notification delivery failed: ${message.slice(0, 180)}`),
      )
    }
  }

  async test(id: string): Promise<void> {
    const row = this.rowById(id)
    await this.deliver(
      row,
      serverT('Rewards Console 测试通知', 'Rewards Console test notification'),
      serverT(
        `这是一条测试通知。渠道「${row.name}」配置可以正常发送消息。`,
        `This is a test notification. The "${row.name}" channel is configured correctly and can send messages.`,
      ),
      'test',
    )
  }

  /**
   * 计划触发或一次「立即运行」多账号会带上 batchId：等同一批次的账号全部结束
   * （包括被跳过的账号）后只发一条合并通知，避免每个账号各发一遍。
   * 没有 batchId 的单账号运行 / 重试保持原有的一次运行一条通知。
   */
  async notifyRunFinished(detail: RunDetailDto): Promise<void> {
    if (detail.run.batchId) {
      await this.notifyBatchIfComplete(detail.run.batchId)
      return
    }
    const eventName = STATUS_EVENT[detail.run.status]
    if (!eventName) return
    const rows = this.listRows().filter((row) => {
      if (row.enabled !== 1) return false
      return parseJson<NotificationEvent[]>(row.events_json, []).includes(eventName)
    })
    if (rows.length === 0) return
    const text = serverT(
      [
        `账号：${detail.run.accountName}`,
        `状态：${eventLabel(eventName)}`,
        detail.run.summary ? `摘要：${detail.run.summary}` : '',
        detail.run.error ? `原因：${detail.run.error}` : '',
        `运行：${detail.run.id}`,
      ]
        .filter(Boolean)
        .join('\n'),
      [
        `Account: ${detail.run.accountName}`,
        `Status: ${eventLabel(eventName)}`,
        detail.run.summary ? `Summary: ${detail.run.summary}` : '',
        detail.run.error ? `Reason: ${detail.run.error}` : '',
        `Run: ${detail.run.id}`,
      ]
        .filter(Boolean)
        .join('\n'),
    )
    const title = `Rewards Console · ${eventLabel(eventName)} · ${detail.run.accountName}`
    const results = await Promise.allSettled(rows.map((row) => this.deliver(row, title, text, eventName)))
    for (const result of results) {
      if (result.status === 'rejected') {
        console.warn('[通知] 投递失败：', result.reason instanceof Error ? result.reason.message : result.reason)
      }
    }
  }

  /**
   * 批次完成条件：没有待触发的随机计划账号，也没有排队/运行中的同批次运行。
   * notification 层不依赖调度器对象，只读取持久化的批次/待触发表，避免循环依赖。
   * 用 notified_at 原子占位，保证同一批次只发一次。
   */
  async notifyBatchIfComplete(batchId: string): Promise<void> {
    const db = this.db
    const batch = db.prepare('SELECT * FROM run_batches WHERE id = ?').get(batchId) as RunBatchRow | undefined
    if (!batch || batch.notified_at) return

    const pending = (
      db
        .prepare("SELECT COUNT(*) AS count FROM scheduled_account_runs WHERE batch_id = ? AND status = 'pending'")
        .get(batchId) as { count: number }
    ).count
    if (pending > 0) return

    const active = (
      db
        .prepare("SELECT COUNT(*) AS count FROM runs WHERE batch_id = ? AND status IN ('queued','running')")
        .get(batchId) as { count: number }
    ).count
    if (active > 0) return

    const now = nowIso()
    const claim = db
      .prepare(
        `UPDATE run_batches
         SET completed_at = COALESCE(completed_at, ?), notified_at = ?
         WHERE id = ? AND notified_at IS NULL`,
      )
      .run(now, now, batchId)
    if (claim.changes === 0) return

    const runs = db
      .prepare(
        `SELECT r.id, r.status, r.summary, r.error, a.name AS account_name
         FROM runs r JOIN accounts a ON a.id = r.account_id
         WHERE r.batch_id = ?
         ORDER BY r.created_at ASC, r.rowid ASC`,
      )
      .all(batchId) as BatchRunRow[]
    const skipped = db
      .prepare(
        `SELECT s.account_id, a.name AS account_name, s.status, s.reason, s.run_at
         FROM scheduled_account_runs s LEFT JOIN accounts a ON a.id = s.account_id
         WHERE s.batch_id = ? AND s.status IN ('skipped','cancelled')
         ORDER BY s.run_at ASC, s.rowid ASC`,
      )
      .all(batchId) as BatchSkippedRow[]

    const events = batchEvents(runs)
    const eventName = overallBatchEvent(events, runs)
    if (!eventName) return

    const rows = this.listRows().filter((row) => {
      if (row.enabled !== 1) return false
      const subscribed = parseJson<NotificationEvent[]>(row.events_json, [])
      return subscribed.some((event) => events.has(event))
    })
    if (rows.length === 0) return

    const totalAccounts = runs.length + skipped.length
    const accountLabel =
      totalAccounts === 1
        ? runs[0]?.account_name ?? skipped[0]?.account_name ?? serverT('账号', 'Account')
        : accountCount(totalAccounts)
    const title = `Rewards Console · ${eventLabel(eventName)} · ${accountLabel}`

    const counts = {
      succeeded: runs.filter((run) => run.status === 'succeeded').length,
      partial: runs.filter((run) => run.status === 'partial').length,
      failed: runs.filter((run) => run.status === 'failed' || run.status === 'interrupted').length,
      needsHuman: runs.filter((run) => run.status === 'needs_human').length,
      cancelled: runs.filter((run) => run.status === 'cancelled').length,
      skipped: skipped.length,
    }
    const textLines: string[] = []
    if (batch.name) textLines.push(serverT(`批次：${batch.name}`, `Batch: ${batch.name}`))
    if (totalAccounts > 1) {
      const zhParts = [
        counts.succeeded > 0 ? `成功 ${counts.succeeded}` : '',
        counts.partial > 0 ? `部分完成 ${counts.partial}` : '',
        counts.failed > 0 ? `失败 ${counts.failed}` : '',
        counts.needsHuman > 0 ? `需人工 ${counts.needsHuman}` : '',
        counts.cancelled > 0 ? `已取消 ${counts.cancelled}` : '',
        counts.skipped > 0 ? `跳过 ${counts.skipped}` : '',
      ].filter(Boolean)
      const enParts = [
        counts.succeeded > 0 ? `succeeded ${counts.succeeded}` : '',
        counts.partial > 0 ? `partially completed ${counts.partial}` : '',
        counts.failed > 0 ? `failed ${counts.failed}` : '',
        counts.needsHuman > 0 ? `needs attention ${counts.needsHuman}` : '',
        counts.cancelled > 0 ? `cancelled ${counts.cancelled}` : '',
        counts.skipped > 0 ? `skipped ${counts.skipped}` : '',
      ].filter(Boolean)
      textLines.push(
        serverT(
          `汇总：${accountCount(totalAccounts)} · ${zhParts.join(' · ')}`,
          `Summary: ${accountCount(totalAccounts)} · ${enParts.join(' · ')}`,
        ),
      )
    }
    for (const run of runs) {
      const detail = run.summary ?? run.error ?? ''
      const errorHint =
        run.error && run.error !== run.summary ? serverT(`原因：${run.error}`, `Reason: ${run.error}`) : ''
      const line =
        [detail, errorHint].filter(Boolean).join(serverT('；', '; ')) || serverT('运行结束', 'Run finished')
      textLines.push(
        serverT(
          `${run.account_name}（${runStatusLabel(run.status)}）：${line}`,
          `${run.account_name} (${runStatusLabel(run.status)}): ${line}`,
        ),
      )
    }
    for (const item of skipped) {
      const name = item.account_name ?? serverT('已删除账号', 'Deleted account')
      textLines.push(
        serverT(
          `${name}（${item.status === 'cancelled' ? '已取消' : '已跳过'}）：${item.reason ?? '未执行'}`,
          `${name} (${item.status === 'cancelled' ? 'Cancelled' : 'Skipped'}): ${item.reason ?? 'Not executed'}`,
        ),
      )
    }
    const text = textLines.join('\n')

    const results = await Promise.allSettled(rows.map((row) => this.deliver(row, title, text, eventName)))
    for (const result of results) {
      if (result.status === 'rejected') {
        console.warn('[通知] 批次投递失败：', result.reason instanceof Error ? result.reason.message : result.reason)
      }
    }
  }

  /** 仅供测试使用：在不暴露任何密钥的前提下，检查渠道会收到哪些事件。 */
  static configuredFieldsFor(type: NotificationType): string[] {
    return CONFIG_FIELDS[type].map((field) => field.key)
  }
}
