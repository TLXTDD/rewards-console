import type { TaskConfig, TaskConfigField, TaskConfigValue, TaskMeta } from '@rewards-console/contracts'
import { badRequest } from '../lib/errors'

const taskList: TaskMeta[] = [
  {
    id: 'session.check',
    name: '会话体检',
    short: '先确认登录态还在',
    description:
      '在执行其它任务前检查登录状态。登录失效或遇到人机校验时立刻进入「待人工处理」，不继续触发后续动作。',
    category: '安全',
    accent: 'sage',
    estimate: '几秒',
    liveSupport: 'full',
    configFields: [],
    defaultConfig: {},
    defaultEnabled: true,
  },
  {
    id: 'rewards.daily',
    name: '每日活动',
    short: '完成今天的每日活动卡片',
    description:
      '打开 Microsoft Rewards 面板的「每日活动」，依次完成未完成的 +10 积分活动卡片（通常每天 3 个）；已完成的卡片会自动跳过。',
    category: '奖励',
    accent: 'amber',
    estimate: '约 1 分钟',
    liveSupport: 'full',
    liveNote: '真实模式会点击面板上的每日活动卡片并核对完成状态。',
    configFields: [],
    defaultConfig: {},
    defaultEnabled: true,
  },
  {
    id: 'rewards.search',
    name: '必应搜索打卡',
    short: '每天 1 次搜索完成打卡',
    description:
      '当前 Rewards 的必应搜索连续打卡每天只需完成 1 次搜索；若面板已显示「搜索 1/1」会自动跳过。演示模式按每次搜索 3 分估算。',
    category: '搜索',
    accent: 'blue',
    estimate: '约 30 秒',
    liveSupport: 'partial',
    liveNote: '真实模式会执行桌面端搜索并核对「搜索 1/1」打卡进度；如今日已完成则跳过，积分到账以面板读数为准。',
    configFields: [
      {
        key: 'desktopCount',
        label: '每日搜索次数（桌面端）',
        type: 'number',
        defaultValue: 1,
        min: 0,
        max: 50,
        help: '当前 Rewards 每天完成 1 次必应搜索即可完成打卡，默认 1；不建议提高。0 表示不执行搜索。',
        suffix: '次',
      },
    ],
    defaultConfig: { desktopCount: 1 },
    defaultEnabled: true,
  },
  {
    id: 'rewards.activities',
    name: '活动与连续打卡',
    short: '核对活动进度并补做可完成项',
    description:
      '读取「活动」与「连续打卡任务」的进度，补做网页上可完成的必应搜索与每日活动；移动应用签到是 Bing 手机 App 专属（网页「立即签入」只跳转到 App 下载页），Edge 激活也需在对应浏览器中手动完成。',
    category: '奖励',
    accent: 'coral',
    estimate: '约 2 分钟',
    liveSupport: 'partial',
    liveNote: '真实模式会补做必应搜索与每日活动并核对连续打卡进度；移动应用签到需在 Bing 手机 App 内完成（网页无法签到），Edge 激活也需手动。',
    configFields: [],
    defaultConfig: {},
    defaultEnabled: true,
  },
  {
    id: 'rewards.dailyTasks',
    name: '日常任务',
    short: '完成「日常任务」区域的搜索、测验与拼图',
    description:
      '打开 Rewards「积分赚取」页的「日常任务」区域，完成未完成的日常任务（搜索、测验、拼图等），并核对「日常任务 n/40」进度；已完成的卡片会自动跳过。',
    category: '奖励',
    accent: 'sage',
    estimate: '约 3 分钟',
    liveSupport: 'partial',
    liveNote: '真实模式会点击并完成搜索、测验与拼图类日常任务；站点改版或其它类型任务可能需要手动处理。',
    configFields: [],
    defaultConfig: {},
    defaultEnabled: true,
  },
]

const byId = new Map(taskList.map((task) => [task.id, task]))

export function listTaskMeta(): TaskMeta[] {
  return taskList.map((task) => ({ ...task, configFields: task.configFields.map((f) => ({ ...f })), defaultConfig: { ...task.defaultConfig } }))
}

export function getTaskMeta(taskId: string): TaskMeta {
  const task = byId.get(taskId)
  if (!task) throw badRequest('UNKNOWN_TASK', `未知任务：${taskId}`)
  return task
}

export function readFieldValue(task: TaskMeta, field: TaskConfigField, raw: unknown): TaskConfigValue {
  if (field.type === 'boolean') {
    if (typeof raw !== 'boolean') {
      throw badRequest('INVALID_TASK_CONFIG', `「${field.label}」需要是布尔值`)
    }
    return raw
  }
  if (field.type === 'number') {
    const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
      throw badRequest('INVALID_TASK_CONFIG', `「${field.label}」需要是整数`)
    }
    if (field.min !== undefined && value < field.min) {
      throw badRequest('INVALID_TASK_CONFIG', `「${field.label}」不能小于 ${field.min}`)
    }
    if (field.max !== undefined && value > field.max) {
      throw badRequest('INVALID_TASK_CONFIG', `「${field.label}」不能大于 ${field.max}`)
    }
    return value
  }
  if (typeof raw !== 'string') {
    throw badRequest('INVALID_TASK_CONFIG', `「${field.label}」需要是文本`)
  }
  if (raw.length > 500) throw badRequest('INVALID_TASK_CONFIG', `「${field.label}」过长`)
  return raw
}

/**
 * 返回补全且通过校验的配置：默认值 <- 已保存的有效值 <- 本次补丁。
 * 未知的补丁键会被拒绝，避免拼写错误悄悄失效。
 */
export function applyTaskConfig(taskId: string, current: TaskConfig, patch: Record<string, unknown> = {}): TaskConfig {
  const task = getTaskMeta(taskId)
  const fieldByKey = new Map(task.configFields.map((field) => [field.key, field]))
  for (const key of Object.keys(patch)) {
    if (!fieldByKey.has(key)) throw badRequest('INVALID_TASK_CONFIG', `未知配置项：${key}`)
  }
  // 2026-12 改版后搜索打卡每天只需 1 次；把旧版默认配置（30 桌面 + 20 移动）平滑迁移到新的默认 1 次。
  // 只在旧默认值同时出现时迁移，不覆盖用户自己改过的其它次数。
  const legacySearchDefaults =
    taskId === 'rewards.search' && current.desktopCount === 30 && current.mobileCount === 20
  const baseCurrent: TaskConfig = legacySearchDefaults ? { ...current, desktopCount: 1 } : current
  const next: TaskConfig = { ...task.defaultConfig }
  for (const field of task.configFields) {
    if (baseCurrent[field.key] !== undefined) {
      next[field.key] = readFieldValue(task, field, baseCurrent[field.key])
    }
    if (patch[field.key] !== undefined) {
      next[field.key] = readFieldValue(task, field, patch[field.key])
    }
    if (next[field.key] === undefined) next[field.key] = field.defaultValue
  }
  return next
}

export function defaultTaskConfig(taskId: string): TaskConfig {
  const task = getTaskMeta(taskId)
  return { ...task.defaultConfig }
}
