import type { AppLanguage } from '@rewards-console/contracts'

/**
 * 服务端国际化：单管理员控制台只有一个全局界面语言，存在 app_settings.language。
 * 生成用户可见文案（任务说明、运行日志/摘要、登录提示、通知正文）时按当前语言选择。
 * 历史运行记录保留生成时的语言；切换语言后新产生的运行与通知使用新语言。
 */
let currentLanguage: AppLanguage = 'zh-CN'

export function setServerLanguage(language: AppLanguage): void {
  currentLanguage = language
}

export function getServerLanguage(): AppLanguage {
  return currentLanguage
}

export function isEnglish(): boolean {
  return currentLanguage === 'en-US'
}

/** 内联双语：中文在前、英文在后；只返回当前语言的一份。 */
export function serverT(zh: string, en: string): string {
  return currentLanguage === 'en-US' ? en : zh
}

/** 带英文单复数变化的双语 helper；中文不区分单复数。 */
export function serverTn(count: number, zh: string, enOne: string, enMany: string): string {
  if (currentLanguage !== 'en-US') return zh
  return count === 1 ? enOne : enMany
}

/** 账号数量短语：「2 个账号」/「2 accounts」。 */
export function accountCount(count: number): string {
  if (currentLanguage !== 'en-US') return `${count} 个账号`
  return `${count} ${count === 1 ? 'account' : 'accounts'}`
}

/**
 * 共享契约（packages/contracts）中的 Zod 自定义校验文案仍以中文作为 source key；
 * 服务端校验失败时按当前语言映射为英文。未收录的 Zod 默认文案原样返回。
 */
const VALIDATION_EN: Record<string, string> = {
  '密码至少需要 8 位': 'Password must be at least 8 characters',
  '请输入用户名': 'Enter a username',
  '请输入账号名称': 'Enter an account name',
  '邮箱格式不正确': 'Invalid email address',
  '请输入计划名称': 'Enter a schedule name',
  '请输入渠道名称': 'Enter a channel name',
  '随机窗口不能小于 0': 'Random window cannot be less than 0',
  '随机窗口不能超过 180 分钟': 'Random window cannot exceed 180 minutes',
}

export function localizeValidationMessage(message: string): string {
  if (currentLanguage !== 'en-US') return message
  return VALIDATION_EN[message] ?? message
}
