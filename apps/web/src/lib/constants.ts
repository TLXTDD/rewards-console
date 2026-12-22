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
  { value: 'serverchan', label: 'Server酱', description: '通过 Server酱 Turbo 推送到微信（sctapi.ftqq.com）' },
  { value: 'pushplus', label: 'PushPlus', description: '通过 pushplus.plus 推送到微信' },
  { value: 'wecom', label: '企业微信机器人', description: '通过企业微信群机器人 Webhook 发送 Markdown' },
  { value: 'dingtalk', label: '钉钉机器人', description: '通过钉钉自定义机器人 Webhook 发送 Markdown' },
  { value: 'feishu', label: '飞书机器人', description: '通过飞书自定义机器人 Webhook 发送文本' },
  { value: 'bark', label: 'Bark', description: '通过 Bark 推送到 iPhone / iPad' },
  { value: 'ntfy', label: 'ntfy', description: '通过 ntfy（公共或自建）推送到手机/桌面' },
  { value: 'gotify', label: 'Gotify', description: '通过自建 Gotify 推送' },
  { value: 'pushdeer', label: 'PushDeer', description: '通过 PushDeer 推送到手机' },
  { value: 'telegram', label: 'Telegram', description: '通过 Bot API 发送到指定会话' },
  { value: 'discord', label: 'Discord', description: '通过 Discord Webhook 发送到频道' },
  { value: 'slack', label: 'Slack', description: '通过 Slack Incoming Webhook 发送到频道' },
  { value: 'email', label: '邮件（SMTP）', description: '通过 SMTP 发送邮件' },
  { value: 'webhook', label: 'Webhook', description: '向任意 HTTP(S) 地址发送 JSON' },
] as const

export const NOTIFICATION_FIELDS: Record<
  string,
  { key: string; label: string; placeholder: string; secret: boolean; hint?: string; optional?: boolean }[]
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
  wecom: [
    {
      key: 'webhookUrl',
      label: '企业微信机器人 Webhook',
      placeholder: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…',
      secret: true,
      hint: '在企业微信群中添加「群机器人」，复制 Webhook 地址。消息以 Markdown 发送。',
    },
  ],
  dingtalk: [
    {
      key: 'webhookUrl',
      label: '钉钉机器人 Webhook',
      placeholder: 'https://oapi.dingtalk.com/robot/send?access_token=…',
      secret: true,
      hint: '在钉钉群中添加自定义机器人并复制 Webhook。',
    },
    {
      key: 'secret',
      label: '加签密钥（可选）',
      placeholder: 'SEC…（未启用加签可留空）',
      secret: true,
      optional: true,
      hint: '机器人安全设置选择「加签」时填写；如使用关键词，请把关键词设为 Rewards（标题中会包含）。',
    },
  ],
  feishu: [
    {
      key: 'webhookUrl',
      label: '飞书机器人 Webhook',
      placeholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/…',
      secret: true,
      hint: '在飞书群中添加自定义机器人并复制 Webhook。',
    },
    {
      key: 'secret',
      label: '签名校验密钥（可选）',
      placeholder: '开启签名校验时填写',
      secret: true,
      optional: true,
      hint: '飞书机器人安全设置开启「签名校验」时填写；否则可留空。',
    },
  ],
  bark: [
    {
      key: 'key',
      label: 'Bark Key',
      placeholder: 'Bark App 中显示的推送 key',
      secret: true,
      hint: '在 Bark App 首页复制 key；保存后不会再回显。',
    },
    {
      key: 'serverUrl',
      label: 'Bark 服务地址（可选）',
      placeholder: '默认 https://api.day.app',
      secret: false,
      optional: true,
      hint: '使用自建 Bark 服务时填写；留空使用官方 api.day.app。',
    },
  ],
  ntfy: [
    {
      key: 'topic',
      label: 'Topic',
      placeholder: '例如 rewards-console',
      secret: false,
      hint: 'ntfy 的主题名；订阅同一 topic 的设备会收到通知。',
    },
    {
      key: 'serverUrl',
      label: 'ntfy 服务地址（可选）',
      placeholder: '默认 https://ntfy.sh',
      secret: false,
      optional: true,
      hint: '使用自建 ntfy 服务时填写；留空使用 ntfy.sh。',
    },
    {
      key: 'token',
      label: '访问令牌（可选）',
      placeholder: '受保护 topic 的 Bearer token',
      secret: true,
      optional: true,
      hint: '公共 topic 可留空；受保护 topic 填写访问令牌。',
    },
  ],
  gotify: [
    {
      key: 'serverUrl',
      label: 'Gotify 服务地址',
      placeholder: 'https://gotify.example.com',
      secret: false,
      hint: '你的 Gotify 服务根地址，例如 https://gotify.example.com。',
    },
    {
      key: 'appToken',
      label: 'App Token',
      placeholder: 'Gotify 应用的 token',
      secret: true,
      hint: '在 Gotify 中创建应用后复制 token。',
    },
  ],
  pushdeer: [
    {
      key: 'pushkey',
      label: 'PushKey',
      placeholder: 'PushDeer 的 PushKey',
      secret: true,
      hint: '在 PushDeer App 或自建服务中获取，保存后不会再回显。',
    },
    {
      key: 'serverUrl',
      label: 'PushDeer 服务地址（可选）',
      placeholder: '默认 https://api2.pushdeer.com',
      secret: false,
      optional: true,
      hint: '使用自建 PushDeer 服务时填写；留空使用官方服务。',
    },
  ],
  telegram: [
    { key: 'botToken', label: 'Bot Token', placeholder: '123456:ABC…', secret: true },
    { key: 'chatId', label: 'Chat ID', placeholder: '例如 123456789', secret: false },
  ],
  discord: [
    {
      key: 'webhookUrl',
      label: 'Discord Webhook 地址',
      placeholder: 'https://discord.com/api/webhooks/…',
      secret: true,
      hint: '在 Discord 频道设置 → 整合 → Webhook 中创建。',
    },
  ],
  slack: [
    {
      key: 'webhookUrl',
      label: 'Slack Webhook 地址',
      placeholder: 'https://hooks.slack.com/services/…',
      secret: true,
      hint: '在 Slack App 中创建 Incoming Webhook。',
    },
  ],
  email: [
    { key: 'host', label: 'SMTP 主机', placeholder: 'smtp.example.com', secret: false },
    { key: 'port', label: 'SMTP 端口', placeholder: '465（SSL）或 587（STARTTLS）', secret: false },
    { key: 'user', label: 'SMTP 用户名', placeholder: 'noreply@example.com', secret: false },
    { key: 'pass', label: 'SMTP 密码 / 授权码', placeholder: '邮箱授权码或应用专用密码', secret: true },
    { key: 'from', label: '发件人地址', placeholder: 'noreply@example.com', secret: false },
    { key: 'to', label: '收件人地址', placeholder: 'you@example.com, other@example.com', secret: false, hint: '多个地址用逗号分隔。' },
  ],
}
