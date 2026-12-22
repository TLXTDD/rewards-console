import type { LogLevel, RunStatus, StepStatus, SessionState } from '@rewards-console/contracts'

interface ZonedParts {
  year: string
  month: string
  day: string
  hour: string
  minute: string
  second: string
}

function getZonedParts(date: Date, timeZone?: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  const parts = formatter.formatToParts(date)
  const map: Record<string, string> = {}
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value
  }
  return {
    year: map.year ?? '0000',
    month: map.month ?? '00',
    day: map.day ?? '00',
    hour: map.hour ?? '00',
    minute: map.minute ?? '00',
    second: map.second ?? '00',
  }
}

function validDate(iso: string | null | undefined): Date | null {
  if (!iso) return null
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatDateTime(
  iso: string | null | undefined,
  options: { timeZone?: string; year?: 'auto' | 'always' | 'never'; seconds?: boolean } = {},
): string {
  const date = validDate(iso)
  if (!date) return '—'
  const parts = getZonedParts(date, options.timeZone)
  const currentYear = new Date().getFullYear()
  const showYear =
    options.year === 'always' || (options.year !== 'never' && Number(parts.year) !== currentYear)
  const clock = options.seconds
    ? `${parts.hour}:${parts.minute}:${parts.second}`
    : `${parts.hour}:${parts.minute}`
  return `${showYear ? `${parts.year}年` : ''}${Number(parts.month)}月${Number(parts.day)}日 ${clock}`
}

export function formatTime(iso: string | null | undefined, withSeconds = true): string {
  const date = validDate(iso)
  if (!date) return '—'
  const parts = getZonedParts(date)
  return withSeconds
    ? `${parts.hour}:${parts.minute}:${parts.second}`
    : `${parts.hour}:${parts.minute}`
}

export function formatRelative(iso: string | null | undefined): string {
  const date = validDate(iso)
  if (!date) return '—'
  const diffMs = Date.now() - date.getTime()
  const future = diffMs < 0
  const abs = Math.abs(diffMs)
  const suffix = future ? '后' : '前'
  if (abs < 60_000) return '刚刚'
  if (abs < 3_600_000) return `${Math.floor(abs / 60_000)} 分钟${suffix}`
  if (abs < 86_400_000) return `${Math.floor(abs / 3_600_000)} 小时${suffix}`
  if (abs < 7 * 86_400_000) return `${Math.floor(abs / 86_400_000)} 天${suffix}`
  return formatDateTime(iso, { year: 'never' })
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1_000) return `${Math.max(0, Math.round(ms))} 毫秒`
  const seconds = ms / 1000
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} 秒`
  const totalSeconds = Math.round(seconds)
  if (totalSeconds < 3_600) return `${Math.floor(totalSeconds / 60)} 分 ${totalSeconds % 60} 秒`
  return `${Math.floor(totalSeconds / 3_600)} 小时 ${Math.floor((totalSeconds % 3_600) / 60)} 分`
}

export function durationBetween(start: string | null | undefined, end: string | null | undefined): string {
  const startDate = validDate(start)
  const endDate = validDate(end)
  if (!startDate || !endDate) return '—'
  return formatDuration(endDate.getTime() - startDate.getTime())
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(Math.round(value))
}

export function dateLabel(dayKey: string): string {
  const [, month, day] = dayKey.split('-')
  return `${Number(month)}/${Number(day)}`
}

export function dayMonthLabel(dayKey: string): string {
  const [, month, day] = dayKey.split('-')
  return `${Number(month)} 月 ${Number(day)} 日`
}

export function initials(name: string): string {
  const clean = name.trim()
  if (!clean) return '?'
  const first = Array.from(clean)[0] ?? '?'
  return first.toUpperCase()
}

export function avatarTone(name: string): number {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) % 997
  return hash % 6
}

export const triggerLabels: Record<string, string> = {
  manual: '手动',
  schedule: '定时',
  retry: '重试',
}

export const sessionTone: Record<SessionState, 'success' | 'neutral' | 'danger' | 'warning'> = {
  connected: 'success',
  unlinked: 'neutral',
  needs_human: 'warning',
  expired: 'danger',
}

export const runTone: Record<RunStatus, 'success' | 'neutral' | 'danger' | 'warning' | 'info' | 'muted'> = {
  queued: 'neutral',
  running: 'info',
  succeeded: 'success',
  partial: 'warning',
  failed: 'danger',
  needs_human: 'warning',
  cancelled: 'muted',
  interrupted: 'danger',
}

export const stepStatusLabels: Record<StepStatus, string> = {
  queued: '等待中',
  running: '执行中',
  success: '完成',
  partial: '部分完成',
  skipped: '已跳过',
  failed: '失败',
  needs_human: '待人工处理',
  cancelled: '已取消',
}

export const stepTone: Record<StepStatus, 'success' | 'neutral' | 'danger' | 'warning' | 'info' | 'muted'> = {
  queued: 'neutral',
  running: 'info',
  success: 'success',
  partial: 'warning',
  skipped: 'muted',
  failed: 'danger',
  needs_human: 'warning',
  cancelled: 'muted',
}

export const triggerTone: Record<string, 'neutral' | 'info' | 'muted'> = {
  manual: 'neutral',
  schedule: 'info',
  retry: 'muted',
}

export const logLevelLabel: Record<LogLevel, string> = {
  info: 'INFO',
  warn: 'WARN',
  error: 'ERROR',
  success: 'OK',
  debug: 'DEBUG',
}

export function isTerminalStatus(status: RunStatus): boolean {
  return ['succeeded', 'partial', 'failed', 'needs_human', 'cancelled', 'interrupted'].includes(status)
}

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function pad2(raw: string): string {
  return String(Number(raw)).padStart(2, '0')
}

/** 尽力为常见的 5 段式 cron 表达式给出友好描述；无法识别时回退为原始值。 */
export function describeCron(expression: string): string {
  const fields = expression.trim().split(/\s+/)
  if (fields.length !== 5) return expression
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields as [string, string, string, string, string]
  const numericMinute = /^\d+$/.test(minute)
  const numericHour = /^\d+$/.test(hour)
  const commonDay = dayOfMonth === '*' && month === '*'

  if (numericMinute && numericHour && commonDay && dayOfWeek === '*') {
    return `每天 ${pad2(hour)}:${pad2(minute)}`
  }
  if (numericMinute && numericHour && commonDay && dayOfWeek === '1-5') {
    return `工作日 ${pad2(hour)}:${pad2(minute)}`
  }
  if (numericMinute && numericHour && commonDay && /^\d$/.test(dayOfWeek)) {
    return `每${WEEKDAY_NAMES[Number(dayOfWeek)]} ${pad2(hour)}:${pad2(minute)}`
  }
  if (minute === '*' && hour === '*' && commonDay && dayOfWeek === '*') return '每分钟'
  if (minute === '0' && hour === '*' && commonDay && dayOfWeek === '*') return '每小时整点'
  if (numericMinute && hour === '*' && commonDay && dayOfWeek === '*') return `每小时第 ${Number(minute)} 分`
  if (numericMinute && /^\*\/\d+$/.test(hour) && commonDay && dayOfWeek === '*') {
    return `每 ${hour.split('/')[1]} 小时的第 ${Number(minute)} 分`
  }
  return expression
}

export function percentage(value: number): string {
  return `${Math.round(Math.max(0, Math.min(100, value)))}%`
}

export function relativeNextRun(iso: string | null | undefined): string {
  return iso ? formatDateTime(iso) : '未安排'
}
