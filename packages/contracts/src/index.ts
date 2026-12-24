import { z } from 'zod'

/* ------------------------------------------------------------------ */
/* 共享枚举与基础类型                                                   */
/* ------------------------------------------------------------------ */

export const SESSION_STATES = ['unlinked', 'connected', 'needs_human', 'expired'] as const
export type SessionState = (typeof SESSION_STATES)[number]

/** 控制台界面与用户可见服务端文案支持的语言；后续增加语言只需扩展此列表与词典。 */
export const APP_LANGUAGES = ['zh-CN', 'en-US'] as const
export type AppLanguage = (typeof APP_LANGUAGES)[number]

export const RUN_STATUSES = [
  'queued',
  'running',
  'succeeded',
  'partial',
  'failed',
  'needs_human',
  'cancelled',
  'interrupted',
] as const
export type RunStatus = (typeof RUN_STATUSES)[number]

export const STEP_STATUSES = [
  'queued',
  'running',
  'success',
  'partial',
  'skipped',
  'failed',
  'needs_human',
  'cancelled',
] as const
export type StepStatus = (typeof STEP_STATUSES)[number]

export const TERMINAL_RUN_STATUSES: RunStatus[] = [
  'succeeded',
  'partial',
  'failed',
  'needs_human',
  'cancelled',
  'interrupted',
]

export const RUN_TRIGGERS = ['manual', 'schedule', 'retry'] as const
export type RunTrigger = (typeof RUN_TRIGGERS)[number]

export const NOTIFICATION_TYPES = [
  'serverchan',
  'pushplus',
  'wecom',
  'dingtalk',
  'feishu',
  'bark',
  'ntfy',
  'gotify',
  'pushdeer',
  'telegram',
  'discord',
  'slack',
  'email',
  'webhook',
] as const
export type NotificationType = (typeof NOTIFICATION_TYPES)[number]

export const NOTIFICATION_EVENTS = [
  'run.succeeded',
  'run.partial',
  'run.failed',
  'run.needs_human',
] as const
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number]

export type TaskConfigValue = string | number | boolean
export type TaskConfig = Record<string, TaskConfigValue>

export interface TaskConfigField {
  key: string
  label: string
  type: 'number' | 'boolean' | 'text'
  defaultValue: TaskConfigValue
  min?: number
  max?: number
  help?: string
  placeholder?: string
  suffix?: string
}

export interface TaskMeta {
  id: string
  name: string
  short: string
  description: string
  category: string
  accent: string
  estimate: string
  /** 真实浏览器（live）执行器对该任务的实现程度。 */
  liveSupport: 'full' | 'partial' | 'unsupported'
  liveNote?: string
  configFields: TaskConfigField[]
  defaultConfig: TaskConfig
  defaultEnabled: boolean
}

/* ------------------------------------------------------------------ */
/* 数据传输对象（DTO）                                                  */
/* ------------------------------------------------------------------ */

export interface AccountDto {
  id: string
  name: string
  email: string
  locale: string
  timezone: string
  enabled: boolean
  notes: string
  sessionState: SessionState
  sessionMessage: string
  sessionCheckedAt: string | null
  lastRunAt: string | null
  points: number
  lifetimePoints: number
  pointsUpdatedAt: string | null
  hasPassword: boolean
  hasTotp: boolean
  createdAt: string
  updatedAt: string
  enabledTaskCount: number
}

export interface AccountTaskSetting {
  accountId: string
  taskId: string
  enabled: boolean
  config: TaskConfig
}

export interface TaskCatalogItem extends TaskMeta {
  accountSettings: AccountTaskSetting[]
}

export interface RunDto {
  id: string
  accountId: string
  accountName: string
  trigger: RunTrigger
  status: RunStatus
  scheduleId: string | null
  /** 同一次「立即运行」多账号或计划触发的批次；单账号运行与重试为 null。 */
  batchId: string | null
  taskIds: string[]
  taskNames: string[]
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  error: string | null
  summary: string | null
  needsHumanReason: string | null
}

export interface RunStepDto {
  id: string
  runId: string
  taskId: string
  taskName: string
  position: number
  status: StepStatus
  startedAt: string | null
  finishedAt: string | null
  message: string
  detail: Record<string, unknown> | null
}

export type LogLevel = 'info' | 'warn' | 'error' | 'success' | 'debug'

export interface RunLogDto {
  id: number
  ts: string
  level: LogLevel
  message: string
  data: Record<string, unknown> | null
}

export interface RunDetailDto {
  run: RunDto
  steps: RunStepDto[]
  logs: RunLogDto[]
}

export interface RunStreamPayload extends RunDetailDto {
  generatedAt: string
}

export interface ScheduleAccountNextRun {
  accountId: string
  runAt: string
}

export interface ScheduleDto {
  id: string
  name: string
  cronExpr: string
  timezone: string
  enabled: boolean
  accountIds: string[]
  taskIds: string[]
  /** 每个账号在基准 cron 时间后随机错开的最大窗口（分钟，0 = 不随机）。 */
  randomWindowMinutes: number
  lastRunAt: string | null
  /** 下一次实际账号运行时间（最早账号；没有可执行账号时回退到基准 cron 时间）。 */
  nextRunAt: string | null
  /** 各账号下一次预计的实际运行时间；随机窗口生效时每个账号各不相同。 */
  accountNextRuns: ScheduleAccountNextRun[]
  createdAt: string
  updatedAt: string
}

export interface PointsSeriesPoint {
  date: string
  total: number
}

export interface PointsAccountDto {
  accountId: string
  name: string
  points: number
  lifetimePoints: number
  pointsUpdatedAt: string | null
  delta: number
  sparkline: { date: string; points: number }[]
}

export interface PointsSnapshotDto {
  id: number
  accountId: string
  accountName: string
  capturedAt: string
  available: number
  lifetime: number
  source: string
}

export interface PointsDto {
  days: number
  totalAvailable: number
  totalLifetime: number
  series: PointsSeriesPoint[]
  accounts: PointsAccountDto[]
  recentSnapshots: PointsSnapshotDto[]
}

export interface OverviewTodayAccount {
  accountId: string
  name: string
  email: string
  sessionState: SessionState
  enabled: boolean
  enabledTaskCount: number
  completedTaskIds: string[]
  lastRun: { id: string; status: RunStatus; finishedAt: string | null } | null
}

export interface OverviewDto {
  totalPoints: number
  totalLifetimePoints: number
  accountCount: number
  connectedCount: number
  needsHumanCount: number
  today: {
    runCount: number
    succeeded: number
    partial: number
    failed: number
    needsHuman: number
  }
  successRate7d: number
  nextSchedule: { id: string; name: string; nextRunAt: string | null } | null
  attention: { accountId: string; name: string; sessionState: SessionState; sessionMessage: string }[]
  recentRuns: RunDto[]
  todayByAccount: OverviewTodayAccount[]
  generatedAt: string
}

export interface NotificationChannelDto {
  id: string
  name: string
  type: NotificationType
  enabled: boolean
  events: NotificationEvent[]
  configuredFields: string[]
  createdAt: string
  updatedAt: string
}

export interface SettingsDto {
  language: AppLanguage
  timezone: string
  maxConcurrency: number
  version: string
  user: { username: string }
  stats: { accounts: number; runs: number; schedules: number }
  /** 远程桌面（noVNC）地址；为 null 表示登录窗口直接打开在运行服务的本机桌面。 */
  liveDesktopUrl: string | null
}

export interface AuthStatusDto {
  setupRequired: boolean
  authenticated: boolean
  user?: { username: string }
}

export interface AuthUserDto {
  username: string
}

/* ------------------------------------------------------------------ */
/* 输入 schema（服务端负责校验，Web 端只复用类型）                       */
/* ------------------------------------------------------------------ */

const password = z.string().min(8, '密码至少需要 8 位').max(200)

export const setupInputSchema = z.object({
  username: z.string().trim().min(1, '请输入用户名').max(40),
  password,
})
export type SetupInput = z.infer<typeof setupInputSchema>

export const loginInputSchema = z.object({
  username: z.string().trim().min(1).max(40),
  password: z.string().min(1).max(200),
})
export type LoginInput = z.infer<typeof loginInputSchema>

export const changePasswordInputSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: password,
})
export type ChangePasswordInput = z.infer<typeof changePasswordInputSchema>

const accountBaseShape = {
  name: z.string().trim().min(1, '请输入账号名称').max(50),
  email: z.string().trim().email('邮箱格式不正确').max(180),
  locale: z.string().trim().min(2).max(24).optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
  enabled: z.boolean().optional(),
  notes: z.string().max(500).optional(),
  password: z.string().max(300).optional(),
  totpSecret: z.string().max(300).optional(),
}

export const accountCreateInputSchema = z.object(accountBaseShape)
export type AccountCreateInput = z.infer<typeof accountCreateInputSchema>

export const accountUpdateInputSchema = z.object({
  name: accountBaseShape.name.optional(),
  email: accountBaseShape.email.optional(),
  locale: accountBaseShape.locale,
  timezone: accountBaseShape.timezone,
  enabled: z.boolean().optional(),
  notes: z.string().max(500).optional(),
  password: z.string().max(300).optional(),
  totpSecret: z.string().max(300).optional(),
})
export type AccountUpdateInput = z.infer<typeof accountUpdateInputSchema>

export const accountTaskUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  config: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
})
export type AccountTaskUpdateInput = z.infer<typeof accountTaskUpdateSchema>

export const runCreateInputSchema = z.object({
  accountId: z.string().min(1),
  taskIds: z.array(z.string().min(1)).max(20).optional(),
})
export type RunCreateInput = z.infer<typeof runCreateInputSchema>

export const runBatchCreateInputSchema = z.object({
  accountIds: z.array(z.string().min(1)).min(1).max(100),
  taskIds: z.array(z.string().min(1)).max(20).optional(),
})
export type RunBatchCreateInput = z.infer<typeof runBatchCreateInputSchema>

export interface RunBatchFailure {
  accountId: string
  code: string
  message: string
}

export interface RunBatchResult {
  /** 没有任何账号成功排队时为 null。 */
  batchId: string | null
  runs: RunDto[]
  failures: RunBatchFailure[]
}

export const scheduleCreateInputSchema = z.object({
  name: z.string().trim().min(1, '请输入计划名称').max(60),
  cronExpr: z.string().trim().min(1).max(80),
  timezone: z.string().trim().min(1).max(80),
  enabled: z.boolean().optional(),
  accountIds: z.array(z.string()).max(100).optional(),
  taskIds: z.array(z.string()).max(20).optional(),
  randomWindowMinutes: z.number().min(0, '随机窗口不能小于 0').max(180, '随机窗口不能超过 180 分钟').optional(),
})
export type ScheduleCreateInput = z.infer<typeof scheduleCreateInputSchema>

export const scheduleUpdateInputSchema = scheduleCreateInputSchema.partial()
export type ScheduleUpdateInput = z.infer<typeof scheduleUpdateInputSchema>

export const notificationCreateInputSchema = z.object({
  name: z.string().trim().min(1, '请输入渠道名称').max(60),
  type: z.enum(NOTIFICATION_TYPES),
  enabled: z.boolean().optional(),
  events: z.array(z.enum(NOTIFICATION_EVENTS)).max(10).optional(),
  config: z.record(z.string(), z.string()).optional(),
})
export type NotificationCreateInput = z.infer<typeof notificationCreateInputSchema>

export const notificationUpdateInputSchema = notificationCreateInputSchema.partial()
export type NotificationUpdateInput = z.infer<typeof notificationUpdateInputSchema>

export const settingsUpdateInputSchema = z.object({
  language: z.enum(APP_LANGUAGES).optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
  maxConcurrency: z.number().int().min(1).max(4).optional(),
})
export type SettingsUpdateInput = z.infer<typeof settingsUpdateInputSchema>

export interface ApiErrorBody {
  error: {
    code: string
    message: string
  }
}

/* ------------------------------------------------------------------ */
/* 两端运行时都可安全使用的小型共享辅助函数                             */
/* ------------------------------------------------------------------ */

export function isTerminalRunStatus(status: RunStatus): boolean {
  return TERMINAL_RUN_STATUSES.includes(status)
}

export const sessionStateLabels: Record<SessionState, string> = {
  connected: '已连接',
  unlinked: '待登录',
  needs_human: '需人工处理',
  expired: '已过期',
}

export const runStatusLabels: Record<RunStatus, string> = {
  queued: '排队中',
  running: '运行中',
  succeeded: '已完成',
  partial: '部分完成',
  failed: '失败',
  needs_human: '需人工处理',
  cancelled: '已取消',
  interrupted: '被中断',
}
