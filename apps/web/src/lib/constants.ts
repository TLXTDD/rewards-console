export const TIMEZONE_OPTIONS = [
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Taipei',
  'Asia/Tokyo',
  'Asia/Singapore',
  'Europe/London',
  'Europe/Berlin',
  'America/Los_Angeles',
  'America/New_York',
  'UTC',
]

export const LOCALE_OPTIONS = [
  { value: 'zh-CN', label: '中文（简体）' },
  { value: 'zh-TW', label: '中文（繁體）' },
  { value: 'en-US', label: 'English (US)' },
  { value: 'ja-JP', label: '日本語' },
]

export const CRON_PRESETS = [
  { label: '每天 08:00', expression: '0 8 * * *' },
  { label: '每天 12:30', expression: '30 12 * * *' },
  { label: '工作日 08:00', expression: '0 8 * * 1-5' },
  { label: '每 6 小时', expression: '0 */6 * * *' },
] as const

export const NOTIFICATION_EVENT_OPTIONS = [
  { value: 'run.succeeded', label: '运行成功', description: '一个账号的整轮任务全部完成' },
  { value: 'run.partial', label: '部分完成', description: '有任务失败，但也有任务完成' },
  { value: 'run.failed', label: '运行失败', description: '整轮任务没有完成任何一项' },
  { value: 'run.needs_human', label: '需要人工处理', description: '登录失效或遇到校验，已暂停这个账号' },
] as const

export const NOTIFICATION_TYPE_OPTIONS = [
  { value: 'webhook', label: 'Webhook', description: '向任意 HTTP(S) 地址发送 JSON' },
  { value: 'serverchan', label: 'Server酱', description: '通过 sctapi.ftqq.com 推送到微信' },
  { value: 'pushplus', label: 'PushPlus', description: '通过 pushplus.plus 推送到微信' },
  { value: 'telegram', label: 'Telegram', description: '通过 Bot API 发送到指定会话' },
] as const

export const NOTIFICATION_FIELDS: Record<
  string,
  { key: string; label: string; placeholder: string; secret: boolean; hint?: string }[]
> = {
  webhook: [
    {
      key: 'url',
      label: 'Webhook 地址',
      placeholder: 'https://example.com/hooks/rewards',
      secret: false,
      hint: '会以 JSON POST，包含 event、title、text、timestamp。',
    },
  ],
  serverchan: [
    {
      key: 'sendKey',
      label: 'SendKey',
      placeholder: 'SCT 开头的 SendKey',
      secret: true,
      hint: '在 sct.ftqq.com 获取，保存后不会再回显。',
    },
  ],
  pushplus: [
    {
      key: 'token',
      label: 'PushPlus Token',
      placeholder: '填写 PushPlus 的 token',
      secret: true,
      hint: '在 pushplus.plus 获取，保存后不会再回显。',
    },
  ],
  telegram: [
    { key: 'botToken', label: 'Bot Token', placeholder: '123456:ABC…', secret: true },
    { key: 'chatId', label: 'Chat ID', placeholder: '例如 123456789', secret: false },
  ],
}
