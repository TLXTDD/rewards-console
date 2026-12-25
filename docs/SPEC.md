# Rewards Console — 产品与接口规格（live-only）

> 状态：v1.4，2026-12-25 实现对齐。**演示模式已彻底移除**：应用只通过 Playwright Chromium 访问真实 Microsoft Rewards。包含简体中文 / English 双语，以及计划运行中检测到掉登录时的自动重新登录。本文档描述当前实现；历史设计取舍见 `docs/PLAN.md`，后续升级建议见 `docs/ROADMAP.md`。

## 1. 目标与边界

- 单管理员、自托管、中英双语的 Microsoft Rewards 自动化控制台：账号、任务、运行、计划、积分、通知、设置。
- 任务通过 Playwright 持久化 Chromium profile 执行；登录可在本机桌面弹出窗口，Docker 部署下在 noVNC 远程桌面完成。
- 不做：多用户/RBAC、验证码绕过、指纹伪装、代理轮换、失败截图、内置 TLS、分布式 worker。
- 站点适配为实验性：无法确认的步骤返回失败/部分完成/需要人工处理，不伪造成功。

## 2. 技术栈与结构

- Node.js 24、pnpm workspace、TypeScript strict；Fastify 5 + Zod；better-sqlite3；croner；React 19 + Vite + TanStack Query；Playwright Chromium；nodemailer。
- 共享契约：`packages/contracts/src/index.ts`（DTO、枚举、输入 schema、`APP_LANGUAGES` / `AppLanguage`）。
- 服务端：`apps/server/src/` — `routes/`（auth、accounts、tasks、runs、schedules、notifications、system）、`services/`（auth、accounts、task-settings、runs、scheduler、notifications、points、overview、settings）、`tasks/`（catalog、live-runtime、types）、`db/`、`lib/`；`i18n.ts` 提供全局服务端语言、`serverT` / `serverTn` / `accountCount` 与共享校验文案映射，`lib/labels.ts` 提供生成时的状态标签。
- 前端：`apps/web/src/` — AppShell、Overview、Accounts/AccountDetail、Tasks、Schedules、Runs/RunDetail、Points、Notifications、Settings、Auth、AccountDialog、NotificationDialog、RunDialog；`i18n/` 提供 `I18nProvider`、`useI18n`、`useLanguageSwitcher`、`core.ts` 与 `en-common/en-components/en-pages.ts` 英文词典。
- E2E：`scripts/e2e.mjs` + `scripts/e2e-server.mts`（测试用 `FakeLiveRuntime`，不访问 Microsoft）；`scripts/check-i18n.mjs` 做静态词条检查。

## 3. 数据与生命周期

数据目录默认 `./data`：`rewards.db`（WAL）、`master.key`（0600）、`profiles/<accountId>/`。启动时自动迁移 schema（`SCHEMA_VERSION = 2`）、补齐账号任务默认行、恢复遗留 running 运行（置 `interrupted`，通知层检查批次）并继续 queued 与 pending 计划账号、重建 cron。

表：`users`、`sessions`、`accounts`、`account_tasks`、`schedules`、`scheduled_account_runs`、`run_batches`、`runs`、`run_steps`、`logs`、`points_snapshots`、`completions`、`notification_channels`、`app_settings`。数据库 snake_case，API camelCase。

- v2 迁移：`schedules` 增加 `random_window_seconds`（默认 1800）与 `random_seed`；`runs` 增加 `batch_id`；新增 `run_batches`、`scheduled_account_runs` 及索引。迁移在事务中执行；已有账号、运行与设置保留。

- 旧版 `app_settings.mode` 键在设置保存时清理；接口不再读取或返回 `mode`。
- `app_settings.language` 保存界面与用户可见内容语言（`zh-CN` 默认 / `en-US`）；不属于 schema 结构变更，v2 数据库无需迁移。启动时 `SettingsService` 读取并设置全局服务端语言。
- 旧版 `demo` 数据如仍存在，按普通历史数据展示；不提供演示数据生成或演示执行。

## 4. 认证与安全

- 首次启动 `/api/auth/setup` 创建唯一管理员（用户名 + ≥8 位密码，scrypt 哈希）；之后 `/api/auth/login`。
- 会话 token 仅出现在 HttpOnly Cookie（SameSite=Lax、Path=/、7 天），DB 存 SHA-256；`COOKIE_SECURE=true` 用于 HTTPS。
- 登录失败 5 次冷却 60 秒；修改密码使其它会话失效并换发当前会话。
- 写接口需同源（带 `Origin` 时校验 Host）；所有输入用 Zod 校验。
- 账号密码、TOTP 密钥、通知配置使用 AES-256-GCM 加密；API 只返回 `hasPassword` / `hasTotp` / `configuredFields`，不回显值；日志不记录凭证。

## 5. 账号

`AccountDto`：`id, name, email, locale, timezone, enabled, notes, hasPassword, hasTotp, sessionState, sessionMessage, sessionCheckedAt, points, enabledTaskCount, lastRunAt, createdAt, updatedAt`。

- 状态：`unlinked`、`connected`、`needs_human`、`expired`（`expired` 保留）。
- `POST /api/accounts/:id/connect`：调用 `liveRuntime.startLogin(account)`。Chromium 打开有头登录窗口；保存密码且 `LIVE_AUTO_LOGIN=true` 时自动尝试填写/提交；轮询 Rewards 面板 DOM 的「可用积分」确认登录，成功置 `connected` 并同步积分；约 10 分钟超时关闭窗口。返回的 `message` 只描述窗口状态，不要求用户复制地址。
- 自动登录遇到由 GitHub 凭据支持的 Microsoft 账户会停在「在 GitHub 上登录」页：`advanceLoginToPasswordEntry` 等待密码框期间，先找「其他登录方法 / Other sign-in options」并点击，再只点「使用密码 / Use your password」（不会点「使用 GitHub 登录」或通行密钥），然后回到标准密码框并继续填写保存的密码。找不到入口或超时则保留窗口交给人工。
- **计划运行自动重新登录**：`LiveRuntime` 新增 `canAutoRelogin(account)`（`!closing && LIVE_AUTO_LOGIN !== 'false' && account.hasPassword`）与 `relogin(account, { signal })`。仅 `RunManager` 对 `trigger_type='schedule'` 的运行调用（cron 自动触发、计划「立即触发」；手动「立即运行」与重试不调用）。见 §7/§8。
- `relogin` 在独立无头（跟随 `LIVE_HEADLESS`）Chromium 中用同一 profile 重新打开 Rewards，复用 `attemptAutoLogin` 填邮箱/密码与 GitHub 联合登录处理，然后轮询已登录的 Rewards 面板：成功后更新积分、把账号置 `connected`（会话提示「计划运行自动重新登录成功…」）；登录页出现验证码/二次验证/通行密钥、明确账号或密码错误、浏览器启动/表单填写失败、窗口被关闭/取消或约 45 秒轮询超时则返回失败结果（`reason` 为 `disabled/no_password/login_window_open/browser_error/sign_in_failed/challenge/timeout/aborted`），不会绕过验证或自动生成 TOTP。若手动登录窗口（`loginWatchers`）仍打开则直接失败，不并发操作同一 profile。`relogin` 的浏览器加入并最终关闭于 `contexts`，取消信号会关闭其 context。
- 前端连接交互：账号页「连接」与账号详情「连接账号 / 重新登录」在点击事件内同步预留名为 `rewards-console-remote-desktop` 的标签页（避免接口返回后被弹窗拦截）；接口成功后导航到 `liveDesktopUrl`；若同名远程桌面已存在（跨域）只聚焦、不刷新正在登录的页面；接口失败则关闭 `about:blank` 占位页（已有远程桌面不受影响）；弹窗仍被拦截时用 info Toast 提示点击页面上的「打开远程登录桌面」链接。
- `POST /api/accounts/:id/disconnect`：置 `unlinked`。删除账号会清理 profile。有活动运行时禁止连接/删除（按路由校验）。
- `GET /api/accounts/:id` 返回 `{account, tasks, recentRuns}`。

## 6. 任务目录

| id | 名称 | 配置 | 行为 |
| --- | --- | --- | --- |
| `session.check` | 会话体检 | 无 | 读取面板可用积分，确认登录态。 |
| `rewards.daily` | 每日活动 | 无 | 点击「每日活动」未完成 +10 卡片（含搜索/测验链接），核对进度。 |
| `rewards.search` | 必应搜索打卡 | `desktopCount` 0–50，默认 1 | 通过「立即搜索」执行桌面搜索，核对 `搜索 1/1`；已完成跳过；进度延迟未确认时 `partial`。 |
| `rewards.activities` | 活动与连续打卡 | 无 | 读取活动/连续打卡进度，补做网页可完成的必应搜索与每日活动；移动应用签到/Edge 为手动。 |
| `rewards.dailyTasks` | 日常任务 | 无 | 完成搜索、测验、拼图卡片，核对 `日常任务 n/40`；`0/0` 跳过。 |

- `TaskMeta` 含 `liveSupport: 'full' | 'partial' | 'unsupported'` 与 `liveNote`（字段名为兼容保留；界面展示为「已适配 / 部分支持 / 未适配」）。`GET /api/tasks` 按当前服务端语言返回本地化副本：任务 `name/short/description/category/estimate/liveNote` 与配置字段 `label/help/suffix`；中文基准数据不被修改，英文名称如 `Bing search check-in`、`Daily tasks`。
- 每个账号独立启停与配置；`PUT /api/accounts/:accountId/tasks/:taskId`。
- 每日完成口径：按账号时区；当天已有 `success` 的任务再次运行标记 `skipped`，不重复执行/加积分；`partial`/`failed` 不记完成。
- 运行器在每个任务开始前执行 `ensureReady`（导航 Rewards 并读取积分/会话）；遇到登录 URL、登录页文本或 `loginBlocked()` 时返回 `needs_human + reason='login'`（会话提示为登录失效），作为计划运行自动重登的触发信号。该检测与任务具体类型无关，第一个任务即可触发。
- 旧默认 `rewards.search.desktopCount` 30/20 自动迁移为 1；启动时为已有账号补齐新增任务行。

## 7. 运行与状态机

- `POST /api/runs`：`{accountId, taskIds?, trigger?}`；单账号运行，`batchId` 为 null。账号互斥，同一账号同时仅一个活动运行；最多 `maxConcurrency` 个账号并发。`GET /api/runs?accountId=&limit=`。
- `POST /api/runs/batch`：`{accountIds[], taskIds?}` → `{batchId, runs, failures}`；供多账号「立即运行」使用。共享批次的运行 `batchId` 相同；部分账号失败（忙碌/停用/无任务等）进入 `failures` 不影响成功入队项；全部失败时 `batchId=null` 且不保留空批次。批次名称为「立即运行」。
- 状态：`queued → running → succeeded | partial | failed | needs_human | cancelled`。
- 未连接/需人工账号：所有步骤 `skipped`，运行 `needs_human`，`needsHumanReason` 说明原因；不启动浏览器。
- 执行前为每项任务建 `run_steps`（`queued`）；运行器逐项执行并写日志；成功后写 `completions`（按账号+任务+日期唯一）并累加积分；结束写 `points_snapshots`（source=`run`）并广播通知。
- 取消：queued 直接 cancelled；running 通过 AbortSignal 中断，剩余步骤 cancelled。重试创建新运行（trigger=`retry`，`batchId=null`）。重启中断的 running 置 `interrupted`，queued 继续；中断运行也会通知批次检查。
- **计划运行自动重新登录（仅 `trigger='schedule'`）**：
  - **前置检查**：账号处于 `needs_human` 或 `expired`、保存了密码且自动登录开启时，先尝试 `relogin`。成功→刷新账号（`connected`）后继续正常创建浏览器会话并执行全部步骤；失败→把失败说明写入账号 `session_message`、保持/置 `needs_human`，`finishEarly('needs_human')`（所有步骤 `skipped`，`needsHumanReason` 为失败说明加「本轮任务未执行」）；若期间取消，走 `finalizeCancelled`。`unlinked`、未保存密码或自动登录关闭不进入此分支（保持原有 needs_human 提前结束）。
  - **运行中掉登录**：某任务返回 `needs_human` 且 `reason='login'` 时，若 `canAutoRelogin` 为真且本次运行尚未尝试过：记录「检测到登录失效，正在尝试自动重新登录…」→ 关闭当前运行会话（释放 profile）→ 调 `relogin(account,{signal})`。成功：记录结果与「自动重新登录成功，正在重试当前任务…」，刷新账号、重新 `createSession` 并**重试当前任务**（同一步骤不重复写 `开始 · 任务` 日志；`started_at` 保持步骤开始时间）；最多自动重试 **1 次**，同一运行再次掉登录即转 `needs_human`。失败：把 outcome 作为 `needs_human` 结果（`challenge` 保留为 `reason='challenge'`，其它按 `login`），正常写步骤/停止后续步骤/账号 `needs_human`。自动重登成功后若无法重新创建浏览器会话，当前步骤记为 `needs_human`（原因含「自动重新登录成功，但无法重新打开浏览器」），后续步骤跳过。
  - 只有计划运行触发自动重登；手动运行/重试遇到登录失效直接保持原 `needs_human`，不尝试自动登录。每次计划运行最多 1 次自动重新登录；成功/失败均在结束时按批次合并通知，不会产生单独通知。会话恢复不影响已记录的每日完成状态：重试仍按当日完成口径跳过已完成任务。
- `GET /api/runs/:id` 返回 `{run, steps, logs}`；`GET /api/runs/:id/stream` 为 SSE，每次发送完整快照，终态发送 `done` 后关闭。
- 运行摘要、步骤消息/名称、日志、`needsHumanReason`、错误、取消/重启提示与批次默认名按**生成时**的服务端语言写入；历史记录不随语言切换回译。`RunDto.taskNames` 由任务 id 在当前任务目录中解析，列表/详情标题会随当前语言显示；`steps[].taskName` 保留创建时写入的语言。英文例：`Completed 5 tasks, +103 points`、`Today's tasks are already complete, skipped 5`、`Run finished · Succeeded · …`。

## 8. 计划与调度

`GET/POST /api/schedules`、`PATCH/DELETE /api/schedules/:id`、`POST /api/schedules/:id/trigger`。

- 字段：`name, cronExpr, timezone, enabled, accountIds[], taskIds[], randomWindowMinutes`（0–180，默认 30；API 允许小数分钟并换算为整秒内部使用）。
- `ScheduleDto` 额外返回 `randomWindowMinutes`、`nextRunAt`（最早账号的实际下次时间；无可用账号时回退基准 cron 时间）与 `accountNextRuns: {accountId, runAt}[]`。
- **自动 cron 触发**：以 `job.currentRun()` 为基准时间；对当前已连接且启用的目标账号，用 `planAccountRuns(seed, baseAt, accountIds, windowSeconds)` 生成每个账号不同的秒级偏移：按 `SHA-256(seed:baseMs:accountId)` 打乱并分配到互不重叠时间槽，槽内随机取秒；`windowSeconds=0` 全部取基准时间。同一基准/种子结果确定，预览和实际一致；不同基准时间重新随机。
- **计划可执行目标**（`resolveTargets` / 预览 / `triggerNow` / `scheduleOccurrence` / 到期扫描）：已连接且启用的账号，或处于 `needs_human` / `expired`、启用、保存了密码且 `LIVE_AUTO_LOGIN !== 'false'`（`RunManager.canAutoRelogin`）的账号；`unlinked`、未保存密码或自动登录关闭的账号不算可执行目标。可自动恢复的待人工账号会出现在 `accountNextRuns` 预览并持有 pending 行，到点入队后由 `RunManager` 前置检查先自动重登。
- 生成后写入 `run_batches(source='schedule')` 与 `scheduled_account_runs(status='pending', run_at)`；调度器每 500ms 扫描到点 pending 行：检查计划仍启用、账号启用且为可执行目标、任务有效，然后以 `trigger='schedule'`、同一 `batchId` 入队；账号不满足条件则标记 skipped/cancelled（记录原因），并触发批次通知检查。已入队运行继续完成，不再受窗口影响。
- `POST /api/schedules/:id/trigger`（界面「立即触发」）不等待随机窗口：立即为当前目标账号排队，共享批次（源计划名称），跳过不可用账号，返回 `{queued, skipped}`；若 queued=0 不保留批次。
- 修改或停用计划会取消尚未触发的 pending 行；删除计划级联删除 pending 行但保留已入队运行；受影响的批次都会通知层复查。重启后 pending 行继续由扫描器处理。
- 计划校验错误、调整/停用 plan 的取消原因、到点跳过原因（未连接/停用/无任务/配置无效/排队失败）按当前服务端语言写入 `scheduled_account_runs.reason`，进而出现在合并通知中。

## 9. 通知

- 类型（14）：`serverchan, pushplus, wecom, dingtalk, feishu, bark, ntfy, gotify, pushdeer, telegram, discord, slack, email, webhook`。
- 事件：`run.succeeded, run.partial, run.failed, run.needs_human`；默认订阅后三者。`run.finished` 不存在。
- **单账号运行**（`batchId=null`，如单个「立即运行」、重试）：`notifyRunFinished` 按 `STATUS_EVENT` 筛选渠道并发送一条运行通知；`cancelled` / `interrupted` 不发。
- **批次运行**（`batchId` 非空，如计划触发、立即触发、多账号「立即运行」）：`notifyRunFinished` 与调度器跳过/取消 pending 后都只调用 `notifyBatchIfComplete(batchId)`。批次完成条件：无 `scheduled_account_runs.status='pending'` 且无同批次 `runs.status IN ('queued','running')`；在事务式 `UPDATE ... WHERE notified_at IS NULL` 原子占位后，每个订阅事件集合的启用渠道只发一条合并通知。事件集合取批次内运行的映射（`interrupted` 视为 `run.failed`，`cancelled` 忽略）；渠道订阅与集合有交集即发送。整体事件：单一事件取它；混合且有成功/部分完成取 `run.partial`；否则有 `needs_human` 取它；否则 `run.failed`。标题形如「Rewards Console · 部分完成 · 2 个账号」（单账号批次用账号名）；正文包含批次名、汇总计数、每个运行的状态/摘要/原因，以及 skipped/cancelled pending 账号的原因。
- 配置字段（必填除注明可选外）：见 README「通知渠道」表；`dingtalk.secret`、`feishu.secret`、`bark.serverUrl`、`ntfy.serverUrl`、`ntfy.token`、`pushdeer.serverUrl` 可选。
- `validateConfig` 逐渠道校验：必填、URL http(s)、邮箱、端口 1–65535；`configuredFields` 只返回非空字段名。更新时同类型合并旧配置（留空保留），更换类型不沿用旧配置。
- 投递：8 秒超时（SMTP 15 秒）；Webhook JSON `{event,title,text,timestamp}`；Server酱表单、PushPlus/企业微信/钉钉/飞书/Bark/ntfy/Gotify/PushDeer/Telegram/Discord/Slack 各自协议；钉钉加签、飞书签名；SMTP 通过 nodemailer（465 隐式 SSL，587/25 STARTTLS）。非 2xx 或业务错误码失败；`POST /api/notifications/:id/test` 返回 200/502 错误体。
- 自动重新登录成功不单独发通知（仍按整批完成后的一条合并通知）；若重登失败导致运行 `needs_human`，批次合并通知的原因/状态包含重登失败说明（如验证码/二次验证）。
- 创建/更新/删除/列表均不返回配置明文。
- 通知标题、正文、邮件主题、Webhook 的 `title/text` 与测试通知按发送时语言生成；`event` 代码与 JSON 结构不变。英文例：`Rewards Console · Succeeded · Alice`、`Batch: Run now`、`Summary: 2 accounts · succeeded 2`、`Status: Succeeded`、`Account:` / `Reason:` / `Run:`；合并/单运行的批次等待与事件选择规则不变。

## 10. 设置

- `GET /api/settings` → `{language, timezone, maxConcurrency, version, user:{username}, stats:{accounts,runs,schedules}, liveDesktopUrl}`；无 `mode` / `demoSeedAvailable`。
- `PATCH /api/settings`：`{language?, timezone?, maxConcurrency?}`；`language` 为 `zh-CN` / `en-US`；时区须为 IANA 时区，并发 1–4。保存时清理旧 `mode` 键。计划时区独立，不随默认时区修改。每次 PATCH 后更新全局服务端语言。
- `liveDesktopUrl` 来自 `LIVE_DESKTOP_URL`，仅接受 http(s)，否则为 null。

## 11. 概览与积分

- `GET /api/overview`：账号数、今日运行统计、7 天成功率、待处理、下次计划、今日账号进度、最近运行、积分合计等。
- `GET /api/points?days=7|30|90`：按天聚合与快照列表；`snapshot.source` 为 `run` 或历史 `seed`（仅兼容旧数据，界面显示「历史数据」）。
- 积分以 Rewards 面板读取与运行增量记录；`session.check` 成功后同步面板读数。

## 12. 前端页面

- `/setup`、`/login`；`/` 概览；`/accounts`、`/accounts/:id`；`/tasks`；`/schedules`；`/runs`、`/runs/:id`；`/points`；`/notifications`；`/settings`。
- 全局显示「浏览器自动执行 · 实验性」说明条；无演示模式横幅/模式切换。账号页/详情/设置页在配置了远程桌面时显示「打开远程登录桌面」。
- 账号页连接、账号详情的连接/重新登录自动打开或复用远程登录桌面标签页；账号页/详情/设置页保留手动链接作为弹窗被拦截时的兜底。
- 通知对话框按类型动态渲染字段；可选字段可留空；编辑时敏感字段留空保持原值；类型切换重新填写必填字段。
- 计划对话框新增「随机错峰窗口（分钟）」输入（默认 30，0–180）与错峰预览；计划卡片显示「错峰 N 分钟」和各账号的下次运行时间（秒级）、下次执行（最早）；`nextRunAt` 使用服务端返回的最早实际时间。
- 计划对话框说明与目标账号提示同步为「已连接或可自动重新登录的启用账号」；设置页自动执行说明补充计划运行自动重登一次与验证/通行密钥/凭据失效转人工的边界；无新增按钮或手动重登入口（自动行为由保存密码与 `LIVE_AUTO_LOGIN` 控制）。
- 多账号「立即运行」对话框提交 `/api/runs/batch`，部分失败账号仍保留在对话框供重新提交；单个账号仍走 `/api/runs`。
- **国际化**：`I18nProvider` 包裹整个应用；`useI18n()` 返回 `{language, setLanguage, t}`。未登录页初始语言取 `localStorage['rewards-console.language']` → 浏览器语言（中文开头用 `zh-CN`，否则 `en-US`）；登录页/初始化页卡片顶部有语言切换按钮（`English` / `中文`），只改本地；登录或初始化成功时 PATCH `/api/settings {language}` 同步服务端。登录后以服务端 `settings.language` 为准（`AppShell` 同步并写入 localStorage）；「设置 → 界面语言」下拉或右上角用户菜单的 `切换到 English` / `切换到中文` 调 `useLanguageSwitcher`：乐观切换本地语言、PATCH、刷新查询（任务目录、运行列表与详情、设置），失败回滚并 Toast。`<html lang>`、`document.title` 同步；日期/相对时间/时长/数字/cron 描述按 locale 格式化；状态、触发、渠道、事件、字段等映射在渲染时翻译。
- 语言切换后新写入的运行、步骤名、摘要、日志、会话提示、通知用新语言；历史运行/通知保留原语言。登录页在本地切换英文但服务端仍中文时，错误凭据/限流/初始化状态等认证错误由前端按错误码显示当前语言；后台任务失败或限流提示等按服务端设置语言。
- 响应式：桌面侧栏、移动抽屉；390px 无横向溢出；支持空状态、骨架、错误重试、toast、键盘焦点。

## 13. 测试与构建

- `pnpm typecheck`：contracts/server/web 严格检查。
- `pnpm test`：Vitest **11 文件 / 60 项**；`createTestApp` 注入 `FakeLiveRuntime`（`tests/fake-live-runtime.ts`）模拟 5 任务成功/跳过/取消，不访问网络；通知测试用本地 HTTP capture server、mock fetch 与 nodemailer spy；含 `schedule-planner.test.ts`、随机错峰实际触发与批次合并集成测试、GitHub 登录页文案匹配测试；`i18n.test.ts` 8 项；`scheduled-relogin.test.ts` 7 项（运行中掉登录自动重登+重试、失败回退（英文）、重试再次掉登录不二次尝试、预检查待人工账号恢复、预检查失败全跳过、未保存密码/未连接/自动登录关闭不纳入计划、手动运行与重试不自动重登）与 `live-runtime.test.ts` 新增 3 项（验证码/二次验证/通行密钥与账号密码错误页面识别、保存密码/`LIVE_AUTO_LOGIN=false` 准入）。`FakeLiveRuntime` 增加 `autoReloginEnabled`、`expireLoginOnce(accountId, times)`、`reloginOutcome`、`reloginCalls`，默认关闭以保持旧用例行为；默认中文用例保持原断言。
- `pnpm i18n:check`：TypeScript AST 扫描 Web 的 `t()`/`translate()` 字面量调用与 `en-*.ts` 词典，检查缺失 key、占位符/单复数（`one` 可省略 `{count}`）一致性、英文译文残留中文（排除品牌 `Server酱`）。当前 665 次字面量调用 / 719 条生效词条，0 缺失、0 不一致；动态 key 由 E2E 英文页面巡检覆盖。
- `pnpm build`：服务端 tsc + 前端 Vite 生产构建。
- `pnpm e2e`：先 build；启动 `scripts/e2e-server.mts`（`FakeLiveRuntime`，测试消息也随语言切换；仅该测试入口额外注册需登录 Cookie 的 `/api/__e2e/scheduled-relogin` 用于模拟掉登录与清除单条完成记录，生产入口不注册）与临时 DATA_DIR，并设置 E2E 用 `LIVE_DESKTOP_URL`（本地假 noVNC 页面）；覆盖 setup → 空态 → **英文空状态**（用户菜单切 English 并刷新验证持久化 → 8 个页面英文标题/空态/无中文残留 → 切回中文）→ 加账号（小满保存密码以验证自动重登）/连接时自动打开远程桌面标签页/重新登录复用标签页/运行/重试 → 多账号概览 → 主要页面/任务抽屉 → 通知 14 渠道与 Webhook/Server酱 → 计划随机窗口与各账号时间/编辑对话框 → **模拟小满运行中掉登录并立即触发计划：自动重新登录、重试会话体检成功、已完成的搜索仍跳过、日志有检测/重登/重试/结果、账号保持已连接、2 账号仍只发 1 条合并通知** → 删除计划 → 多账号立即运行批次只发 1 条合并通知 → 设置 → 移动端 → 改密/退出/英文登录页与英文错误/英文新密码登录同步服务端语言 → **英文已登录**（设置/任务目录/计划空态/新建计划对话框/通知/积分均无中文残留；英文运行摘要/跳过日志/Webhook 通知/运行详情；用户菜单切回中文且历史英文摘要保留）→ console/5xx 检查。当前 E2E 账号=2、运行=8、约 36–38 秒。
- 生产入口 `apps/server/src/index.ts` 始终构造 `PlaywrightLiveRuntime`；`BuildApplicationOptions.liveRuntime` 仅供测试注入。

## 14. 已知限制

- 真实 Rewards 页面/选择器可能改版；账号资格、地区、验证码/二次验证会导致失败或需人工；不绕过风控。
- 移动应用签到（Bing 手机 App 专属）与 Edge 激活无法由桌面 Chromium 完成；TOTP 不自动生成；无失败截图。
- 外部通知渠道真实投递未在自动化中验证；不内置通知重试队列；SMTP 依赖服务商。
- GitHub 联合登录处理依赖 Microsoft 页面文案；通行密钥/验证码/二次验证仍需手动。成功登录后的密码提交未在真实 GitHub 关联账号上重新验证（已验证到密码框）。
- 随机窗口实际入队受 500ms 扫描粒度影响；窗口内账号不可用会被跳过；多个计划撞同一账号仍按账号互斥跳过。合并通知要等批次最晚账号结束才发出。
- 无多用户/RBAC、无内置 TLS、无独立 worker；重启中断 running；`expired` 状态保留未用。
- Docker 已验证 `linux/arm64`；其它架构、HTTPS 反代与 noVNC 反代未实测。
- 国际化仅支持简体中文与 English；账号浏览器 locale 的繁中/日文等选项不影响控制台语言。服务端控制台日志（Docker logs）和少量内部错误仍为中文；历史运行/摘要/日志/通知与用户输入不翻译；语言切换不回溯旧记录。动态 key（如状态/渠道映射）由英文页面巡检与词典覆盖，而非全部静态可见。
- 自动重新登录仅限计划触发（cron/计划立即触发）；手动运行、重试、单账号直接运行不启用。要求保存密码且 `LIVE_AUTO_LOGIN !== 'false'`；`unlinked` 不自动连接。每次计划运行最多自动重登 1 次并重试当前任务 1 次；遇到验证码、二次验证/TOTP、通行密钥、密码错误、登录窗口占用或超时转为 `needs_human`（约 45 秒轮询窗口，表单填写阶段另有超时）。待人工账号只要仍满足条件会在后续计划继续每次尝试一次；长期人工验证失败时需手动处理或关闭 `LIVE_AUTO_LOGIN`。真实 Microsoft 凭据提交成功后的自动重登未用真实账号验证，但自动登录到密码页、验证页识别与完整运行编排已由 E2E/单测覆盖。
