/** Component dictionary: filled by the components i18n workstream. */
import type { EnglishEntry } from './core'

export const EN_COMPONENTS: Record<string, EnglishEntry> = {
  /* ------------------------------------------------------------------ */
  /* Shared UI, toast, dialogs                                           */
  /* ------------------------------------------------------------------ */
  '取消': 'Cancel',
  '关闭': 'Close',
  '确认': 'Confirm',
  '重试': 'Retry',
  '加载失败': 'Failed to load',
  '正在加载': 'Loading',
  '关闭提示': 'Dismiss notification',
  '保存修改': 'Save changes',
  '没有保存成功': "Couldn't save",
  '正在读取账号与任务…': 'Loading accounts and tasks…',
  'useRunDialog 必须在 RunDialogProvider 内部使用': 'useRunDialog must be used inside RunDialogProvider',
  'useToast 必须在 ToastProvider 内部使用': 'useToast must be used inside ToastProvider',

  /* ------------------------------------------------------------------ */
  /* AccountDialog                                                       */
  /* ------------------------------------------------------------------ */
  '账号信息已更新': 'Account updated',
  '账号已创建。下一步请到账号页完成连接。': 'Account created. Next, go to the Accounts page to connect it.',
  '编辑账号': 'Edit account',
  '添加账号': 'Add account',
  '修改账号资料。密码和 TOTP 密钥只会加密保存在本机，接口与页面都不会回显。':
    'Update the account details. Passwords and TOTP secrets are stored encrypted on this machine only and are never shown in the UI or returned by the API.',
  '账号密码与 TOTP 密钥都是可选项，保存时会用主密钥加密。你也可以先创建账号，稍后再补充。':
    'The account password and TOTP secret are optional and are encrypted with the master key when saved. You can also create the account first and add them later.',
  '创建账号': 'Create account',
  '账号名称': 'Account name',
  '例如：主账号': 'e.g. Main account',
  'Microsoft 邮箱': 'Microsoft email',
  '界面语言': 'Interface language',
  '用于浏览器 locale 设置。': 'Used for the browser locale.',
  '账号时区': 'Account time zone',
  '决定每日任务完成状态的日期边界。': 'Sets the day boundary for daily task completion status.',
  '登录密码（可选）': 'Sign-in password (optional)',
  '已保存密码。留空表示不修改。连接时会尝试用它自动登录；验证码/二次验证仍需手动完成。':
    'A password is saved. Leave blank to keep it. It will be used to try signing in automatically when connecting; verification codes and two-factor prompts still need to be completed manually.',
  '当前没有保存密码，填写后会加密保存，并在连接时尝试自动登录。':
    'No password is saved. If you enter one, it will be stored encrypted and used to try signing in automatically when connecting.',
  '填写后会加密保存在本机，不会在界面中回显；连接时会尝试用它自动登录，验证码/二次验证仍需手动完成。':
    'Stored encrypted on this machine and never shown in the UI. It will be used to try signing in automatically when connecting; verification codes and two-factor prompts still need to be completed manually.',
  '留空保持不变': 'Leave blank to keep unchanged',
  '可留空': 'Optional',
  'TOTP 密钥（可选）': 'TOTP secret (optional)',
  '已保存 TOTP 密钥。留空表示不修改。当前版本需手动完成验证。':
    'A TOTP secret is saved. Leave blank to keep it. Verification must currently be completed manually.',
  '当前没有保存 TOTP 密钥。': 'No TOTP secret is saved.',
  '仅加密保存，当前版本不自动填写二次验证码。':
    'Stored encrypted only. This version does not fill in two-factor codes automatically.',
  '备注': 'Notes',
  '例如账号用途、地区说明；最多 500 字。': 'e.g. what the account is used for or its region; up to 500 characters.',
  '写一些只有自己需要知道的备注': 'Add notes just for your own reference',
  '启用这个账号': 'Enable this account',
  '停用后不会参与计划调度或立即运行，但历史记录会保留。':
    'When disabled, it will not be included in scheduled or immediate runs, but its history is kept.',

  /* ------------------------------------------------------------------ */
  /* Account locale options (LOCALE_OPTIONS in lib/constants.ts)         */
  /* ------------------------------------------------------------------ */
  '中文（简体）': 'Chinese (Simplified)',
  '中文（繁體）': 'Chinese (Traditional)',
  'English (US)': 'English (US)',
  '日本語': 'Japanese',

  /* ------------------------------------------------------------------ */
  /* NotificationDialog + notification options/fields (lib/constants.ts) */
  /* ------------------------------------------------------------------ */
  '请填写「{label}」。': 'Please fill in "{label}".',
  '通知渠道已更新': 'Notification channel updated',
  '通知渠道已添加': 'Notification channel added',
  '编辑通知渠道': 'Edit notification channel',
  '添加通知渠道': 'Add notification channel',
  '运行结束、失败或需要人工处理时，把结果发到你指定的地方。':
    'Send the results to a destination of your choice when a run ends, fails, or needs manual attention.',
  '添加渠道': 'Add channel',
  '正在更换渠道类型，请重新填写新类型的全部配置；旧配置不会被沿用。':
    "Changing the channel type. Please fill in all settings for the new type; the old settings won't be reused.",
  '出于安全考虑，已保存的配置不会在页面中回显。留空表示保持原值。':
    'For security, saved settings are not shown on this page. Leave a field blank to keep its current value.',
  '渠道名称': 'Channel name',
  '例如：我的微信通知': 'e.g. My WeChat notifications',
  '渠道类型': 'Channel type',
  '渠道配置': 'Channel settings',
  '已保存，留空表示不修改。': 'Saved; leave blank to keep unchanged.',
  '可选，留空保持不变': 'Optional; leave blank to keep unchanged',
  '在什么时候通知': 'When to notify',
  '只勾选你关心的结果。取消全部勾选后，渠道只能用于手动测试。':
    'Check only the outcomes you care about. If none are checked, the channel can only be used for manual tests.',
  '通知触发事件': 'Notification events',
  '启用这个渠道': 'Enable this channel',
  '停用后仍然可以点击「发送测试」，但不会收到运行事件。':
    'When disabled, you can still click "Send test", but the channel will not receive run events.',

  // NOTIFICATION_TYPE_OPTIONS
  'Server酱': 'Server酱',
  '通过 Server酱 Turbo 推送到微信（sctapi.ftqq.com）': 'Send to WeChat via Server酱 Turbo (sctapi.ftqq.com)',
  'PushPlus': 'PushPlus',
  '通过 pushplus.plus 推送到微信': 'Send to WeChat via pushplus.plus',
  '企业微信机器人': 'WeCom bot',
  '通过企业微信群机器人 Webhook 发送 Markdown': 'Send Markdown via a WeCom group bot webhook',
  '钉钉机器人': 'DingTalk bot',
  '通过钉钉自定义机器人 Webhook 发送 Markdown': 'Send Markdown via a DingTalk custom bot webhook',
  '飞书机器人': 'Feishu bot',
  '通过飞书自定义机器人 Webhook 发送文本': 'Send text via a Feishu custom bot webhook',
  'Bark': 'Bark',
  '通过 Bark 推送到 iPhone / iPad': 'Push to iPhone / iPad via Bark',
  'ntfy': 'ntfy',
  '通过 ntfy（公共或自建）推送到手机/桌面': 'Push to phone/desktop via ntfy (public or self-hosted)',
  'Gotify': 'Gotify',
  '通过自建 Gotify 推送': 'Push via a self-hosted Gotify server',
  'PushDeer': 'PushDeer',
  '通过 PushDeer 推送到手机': 'Push to phone via PushDeer',
  'Telegram': 'Telegram',
  '通过 Bot API 发送到指定会话': 'Send to a chat via the Telegram Bot API',
  'Discord': 'Discord',
  '通过 Discord Webhook 发送到频道': 'Send to a Discord channel via webhook',
  'Slack': 'Slack',
  '通过 Slack Incoming Webhook 发送到频道': 'Send to a Slack channel via Incoming Webhook',
  '邮件（SMTP）': 'Email (SMTP)',
  '通过 SMTP 发送邮件': 'Send email via SMTP',
  'Webhook': 'Webhook',
  '向任意 HTTP(S) 地址发送 JSON': 'POST JSON to any HTTP(S) endpoint',

  // NOTIFICATION_EVENT_OPTIONS
  '运行成功': 'Run succeeded',
  '一个账号的整轮任务全部完成': 'All tasks completed for an account in this run',
  '部分完成': 'Partially completed',
  '有任务失败，但也有任务完成': 'Some tasks failed, but others completed',
  '运行失败': 'Run failed',
  '整轮任务没有完成任何一项': 'No task in the run completed',
  '需要人工处理': 'Needs attention',
  '登录失效或遇到校验，已暂停这个账号': 'Session expired or verification required; this account is paused',

  // NOTIFICATION_FIELDS: webhook
  'Webhook 地址': 'Webhook URL',
  'https://example.com/hooks/rewards': 'https://example.com/hooks/rewards',
  '会以 JSON POST，包含 event、title、text、timestamp。':
    'Sent as a JSON POST with event, title, text, and timestamp fields.',
  // NOTIFICATION_FIELDS: serverchan
  'SendKey': 'SendKey',
  'SCT 开头的 SendKey': 'SendKey starting with SCT',
  '在 sct.ftqq.com 获取，保存后不会再回显。': 'Get it from sct.ftqq.com. It will not be shown again after saving.',
  // NOTIFICATION_FIELDS: pushplus
  'PushPlus Token': 'PushPlus Token',
  '填写 PushPlus 的 token': 'Enter your PushPlus token',
  '在 pushplus.plus 获取，保存后不会再回显。': 'Get it from pushplus.plus. It will not be shown again after saving.',
  // NOTIFICATION_FIELDS: wecom
  '企业微信机器人 Webhook': 'WeCom bot webhook',
  'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…':
    'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…',
  '在企业微信群中添加「群机器人」，复制 Webhook 地址。消息以 Markdown 发送。':
    'Add a group bot to your WeCom group and copy its webhook URL. Messages are sent as Markdown.',
  // NOTIFICATION_FIELDS: dingtalk
  '钉钉机器人 Webhook': 'DingTalk bot webhook',
  'https://oapi.dingtalk.com/robot/send?access_token=…': 'https://oapi.dingtalk.com/robot/send?access_token=…',
  '在钉钉群中添加自定义机器人并复制 Webhook。': 'Add a custom bot to your DingTalk group and copy its webhook URL.',
  '加签密钥（可选）': 'Signing secret (optional)',
  'SEC…（未启用加签可留空）': 'SEC… (leave blank if signing is not enabled)',
  '机器人安全设置选择「加签」时填写；如使用关键词，请把关键词设为 Rewards（标题中会包含）。':
    'Fill this in if the bot’s security setting uses signing. If you use a keyword, set it to Rewards (included in titles).',
  // NOTIFICATION_FIELDS: feishu
  '飞书机器人 Webhook': 'Feishu bot webhook',
  'https://open.feishu.cn/open-apis/bot/v2/hook/…': 'https://open.feishu.cn/open-apis/bot/v2/hook/…',
  '在飞书群中添加自定义机器人并复制 Webhook。': 'Add a custom bot to your Feishu group and copy its webhook URL.',
  '签名校验密钥（可选）': 'Signature verification secret (optional)',
  '开启签名校验时填写': 'Enter if signature verification is enabled',
  '飞书机器人安全设置开启「签名校验」时填写；否则可留空。':
    'Fill this in if the Feishu bot’s security settings enable signature verification; otherwise leave it blank.',
  // NOTIFICATION_FIELDS: bark
  'Bark Key': 'Bark Key',
  'Bark App 中显示的推送 key': 'Push key shown in the Bark app',
  '在 Bark App 首页复制 key；保存后不会再回显。':
    'Copy the key from the Bark app home screen. It will not be shown again after saving.',
  'Bark 服务地址（可选）': 'Bark server URL (optional)',
  '默认 https://api.day.app': 'Default: https://api.day.app',
  '使用自建 Bark 服务时填写；留空使用官方 api.day.app。':
    'Enter for a self-hosted Bark server; leave blank to use api.day.app.',
  // NOTIFICATION_FIELDS: ntfy
  'Topic': 'Topic',
  '例如 rewards-console': 'e.g. rewards-console',
  'ntfy 的主题名；订阅同一 topic 的设备会收到通知。':
    'ntfy topic name; devices subscribed to the same topic receive the notification.',
  'ntfy 服务地址（可选）': 'ntfy server URL (optional)',
  '默认 https://ntfy.sh': 'Default: https://ntfy.sh',
  '使用自建 ntfy 服务时填写；留空使用 ntfy.sh。':
    'Enter for a self-hosted ntfy server; leave blank to use ntfy.sh.',
  '访问令牌（可选）': 'Access token (optional)',
  '受保护 topic 的 Bearer token': 'Bearer token for a protected topic',
  '公共 topic 可留空；受保护 topic 填写访问令牌。':
    'Leave blank for public topics; enter an access token for protected topics.',
  // NOTIFICATION_FIELDS: gotify
  'Gotify 服务地址': 'Gotify server URL',
  'https://gotify.example.com': 'https://gotify.example.com',
  '你的 Gotify 服务根地址，例如 https://gotify.example.com。':
    'Base URL of your Gotify server, e.g. https://gotify.example.com.',
  'App Token': 'App Token',
  'Gotify 应用的 token': 'Token of your Gotify application',
  '在 Gotify 中创建应用后复制 token。': 'Create an application in Gotify, then copy its token.',
  // NOTIFICATION_FIELDS: pushdeer
  'PushKey': 'PushKey',
  'PushDeer 的 PushKey': 'PushDeer PushKey',
  '在 PushDeer App 或自建服务中获取，保存后不会再回显。':
    'Get it from the PushDeer app or a self-hosted server. It will not be shown again after saving.',
  'PushDeer 服务地址（可选）': 'PushDeer server URL (optional)',
  '默认 https://api2.pushdeer.com': 'Default: https://api2.pushdeer.com',
  '使用自建 PushDeer 服务时填写；留空使用官方服务。':
    'Enter for a self-hosted PushDeer server; leave blank to use the official service.',
  // NOTIFICATION_FIELDS: telegram
  'Bot Token': 'Bot Token',
  '123456:ABC…': '123456:ABC…',
  'Chat ID': 'Chat ID',
  '例如 123456789': 'e.g. 123456789',
  // NOTIFICATION_FIELDS: discord
  'Discord Webhook 地址': 'Discord webhook URL',
  'https://discord.com/api/webhooks/…': 'https://discord.com/api/webhooks/…',
  '在 Discord 频道设置 → 整合 → Webhook 中创建。':
    'Create one in Discord channel settings → Integrations → Webhooks.',
  // NOTIFICATION_FIELDS: slack
  'Slack Webhook 地址': 'Slack webhook URL',
  'https://hooks.slack.com/services/…': 'https://hooks.slack.com/services/…',
  '在 Slack App 中创建 Incoming Webhook。': 'Create an Incoming Webhook in your Slack app.',
  // NOTIFICATION_FIELDS: email
  'SMTP 主机': 'SMTP host',
  'smtp.example.com': 'smtp.example.com',
  'SMTP 端口': 'SMTP port',
  '465（SSL）或 587（STARTTLS）': '465 (SSL) or 587 (STARTTLS)',
  'SMTP 用户名': 'SMTP username',
  'noreply@example.com': 'noreply@example.com',
  'SMTP 密码 / 授权码': 'SMTP password / auth code',
  '邮箱授权码或应用专用密码': 'Email auth code or app-specific password',
  '发件人地址': 'From address',
  '收件人地址': 'Recipient addresses',
  'you@example.com, other@example.com': 'you@example.com, other@example.com',
  '多个地址用逗号分隔。': 'Separate multiple addresses with commas.',

  /* ------------------------------------------------------------------ */
  /* ScheduleDialog + CRON_PRESETS                                       */
  /* ------------------------------------------------------------------ */
  '请填写 cron 表达式。': 'Please enter a cron expression.',
  '随机错峰窗口需要在 0–180 分钟之间。': 'The random stagger window must be between 0 and 180 minutes.',
  '计划已更新': 'Schedule updated',
  '计划已创建': 'Schedule created',
  '编辑计划': 'Edit schedule',
  '新建计划': 'New schedule',
  '计划会按设定的时区触发；到点后每个已连接或可自动重新登录的启用账号会在随机错峰窗口内各自触发，避免同时完成。':
    'Schedules trigger in the configured time zone. When due, each enabled account that is connected or can sign in again automatically triggers at a random time within the stagger window so they do not finish at the same moment.',
  '创建计划': 'Create schedule',
  '计划名称': 'Schedule name',
  '例如：每日早晨巡航': 'e.g. Morning daily run',
  '时区': 'Time zone',
  '触发时间的时区，与显示时间无关。': 'Time zone for trigger times, independent of how times are displayed.',
  '执行频率': 'Frequency',
  '每天 08:00': 'Every day at 08:00',
  '每天 12:30': 'Every day at 12:30',
  '工作日 08:00': 'Weekdays at 08:00',
  '每 6 小时': 'Every 6 hours',
  '自定义 cron': 'Custom cron',
  'cron 表达式': 'Cron expression',
  '标准 5 段 cron，或带秒的 6 段 cron。': 'Standard 5-field cron, or 6-field cron with seconds.',
  '来自上面的预设，选择「自定义 cron」可直接编辑。':
    'From the preset above; choose "Custom cron" to edit it directly.',
  '时间预览': 'Time preview',
  '请输入 cron 表达式': 'Enter a cron expression',
  '随机错峰窗口（分钟）': 'Random stagger window (minutes)',
  '基准时间到点后，每个账号在这个窗口内随机错开执行；0 = 所有账号同时触发（不推荐）。':
    'After the base time, each account starts at a random offset within this window; 0 = all accounts trigger at once (not recommended).',
  '错峰预览': 'Stagger preview',
  '基准时间后 0–{minutes} 分钟内随机': 'Random within 0–{minutes} minutes after the base time',
  '所有账号在基准时间同时触发': 'All accounts trigger at the base time together',
  '每个账号时间不同，实际时间以计划卡片为准':
    'Each account gets a different time; the schedule card shows the actual times',
  '推荐设置 30 分钟以上以降低同时触发的风险':
    'Set 30 minutes or more to reduce the risk of simultaneous triggers',
  '启用这个计划': 'Enable this schedule',
  '停用后保留配置，但不再按时间触发；仍然可以手动点「立即触发」。':
    'When disabled, settings are kept but it no longer triggers on schedule; you can still trigger it manually.',
  '目标账号': 'Target accounts',
  '不勾选 = 所有启用账号中当前已连接，或保存了密码并可自动重新登录的账号；其余账号会被跳过。':
    'Unchecked = all enabled accounts that are currently connected or can sign in again automatically with a saved password; other accounts are skipped.',
  '改为全部账号': 'Use all accounts',
  '还没有账号，创建计划后要到账号页添加账号才会实际执行。':
    'No accounts yet. After creating the schedule, add accounts on the Accounts page for it to run.',
  '已停用': 'Disabled',
  '执行任务': 'Tasks',
  '不勾选 = 每个账号执行自己启用的任务；勾选后按这里指定的任务执行。':
    'Unchecked = each account runs its own enabled tasks; checked = run the tasks selected here.',
  '改为账号各自启用的任务': "Use each account's enabled tasks",

  /* ------------------------------------------------------------------ */
  /* RunDialog                                                           */
  /* ------------------------------------------------------------------ */
  '请至少选择一个已连接的账号。': 'Select at least one connected account.',
  '未知账号': 'Unknown account',
  '没有账号提交成功，请查看下面的原因。': 'No accounts were submitted successfully. See the reasons below.',
  '已提交 {count} 个账号，全部结束后会合并发送一条通知':
    '{count} accounts submitted; one combined notification will be sent when they all finish.',
  '已提交 1 个运行': '1 run submitted',
  '没有提交运行': 'No runs submitted',
  '立即运行': 'Run now',
  '选择一个或多个账号，马上开始一轮任务。每次运行都会写入历史记录。':
    'Select one or more accounts to start a round of tasks now. Every run is saved to history.',
  '重新运行 {count} 个账号': { one: 'Rerun {count} account', other: 'Rerun {count} accounts' },
  '运行 {count} 个账号': { one: 'Run {count} account', other: 'Run {count} accounts' },
  '运行': 'Run',
  '无法准备运行': "Couldn't prepare the run",
  '没有提交成功': 'Submission failed',
  '已提交 {count} 个运行': { one: '{count} run submitted', other: '{count} runs submitted' },
  '其余 {count} 个账号没有提交成功，已在下方列出。可以选择「重新运行」再试一次。': {
    one: 'The other account was not submitted and is listed below. Choose "Rerun" to try again.',
    other: 'The other {count} accounts were not submitted and are listed below. Choose "Rerun" to try again.',
  },
  '这次提交的账号都已进入队列。': 'All accounts in this submission are queued.',
  '选择账号': 'Select accounts',
  '仅已连接的账号可以立即运行；待登录或需人工处理的账号请先到账号页处理。':
    'Only connected accounts can run immediately. For accounts not signed in or needing attention, go to the Accounts page first.',
  '全选已连接': 'Select all connected',
  '还没有账号。': 'No accounts yet. ',
  '去添加账号': 'Add an account',
  '还没有已连接的账号。': 'No connected accounts yet. ',
  '去账号页完成连接': 'Connect on the Accounts page',
  '选择要运行的账号': 'Select accounts to run',
  '{count} 个任务已启用': { one: '{count} task enabled', other: '{count} tasks enabled' },
  '指定任务（可选）': 'Specific tasks (optional)',
  '不勾选时，每个账号会执行自己启用的任务；勾选后，选中账号都执行这些任务。':
    'If none are checked, each account runs its own enabled tasks; if checked, the selected accounts run these tasks.',
  '改回使用账号各自启用的任务': "Use each account's enabled tasks again",

  /* ------------------------------------------------------------------ */
  /* RunList                                                             */
  /* ------------------------------------------------------------------ */
  '、': ', ',
  '没有任务': 'No tasks',
  '等 {count} 项': 'and {count} more',
  '等待开始': 'Waiting to start',
  '尚无摘要': 'No summary yet',

  /* ------------------------------------------------------------------ */
  /* Status / trigger badges (contracts + lib/format label maps)         */
  /* ------------------------------------------------------------------ */
  '已连接': 'Connected',
  '待登录': 'Not signed in',
  '需人工处理': 'Needs attention',
  '已过期': 'Expired',
  '排队中': 'Queued',
  '运行中': 'Running',
  '已完成': 'Completed',
  '失败': 'Failed',
  '已取消': 'Canceled',
  '被中断': 'Interrupted',
  '等待中': 'Waiting',
  '执行中': 'Running',
  '完成': 'Done',
  '已跳过': 'Skipped',
  '待人工处理': 'Needs attention',
  '手动': 'Manual',
  '定时': 'Scheduled',

  /* ------------------------------------------------------------------ */
  /* taskVisuals + Charts                                                */
  /* ------------------------------------------------------------------ */
  '已适配': 'Supported',
  '部分支持': 'Partially supported',
  '未适配': 'Not supported',
  '还没有积分趋势': 'No points trend yet',
  '运行账号任务后，这里会按每次运行的积分快照自动生成走势。':
    'After accounts run tasks, a trend will be generated here from the points snapshot of each run.',
  '积分趋势：{count} 个数据点，从 {from} 到 {to}': {
    one: 'Points trend: {count} data point, from {from} to {to}',
    other: 'Points trend: {count} data points, from {from} to {to}',
  },
}
