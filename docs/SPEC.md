# Rewards Console — 产品与接口规格（live-only）

> 状态：v1.1，2026-12-22 实现对齐。**演示模式已彻底移除**：应用只通过 Playwright Chromium 访问真实 Microsoft Rewards。本文档描述当前实现；历史设计取舍见 `docs/PLAN.md`。

## 1. 目标与边界

- 单管理员、自托管的 Microsoft Rewards 自动化控制台：账号、任务、运行、计划、积分、通知、设置。
- 任务通过 Playwright 持久化 Chromium profile 执行；登录可在本机桌面弹出窗口，Docker 部署下在 noVNC 远程桌面完成。
- 不做：多用户/RBAC、验证码绕过、指纹伪装、代理轮换、失败截图、内置 TLS、分布式 worker。
- 站点适配为实验性：无法确认的步骤返回失败/部分完成/需要人工处理，不伪造成功。

## 2. 技术栈与结构

- Node.js 24、pnpm workspace、TypeScript strict；Fastify 5 + Zod；better-sqlite3；croner；React 19 + Vite + TanStack Query；Playwright Chromium；nodemailer。
- 共享契约：`packages/contracts/src/index.ts`（DTO、枚举、输入 schema）。
- 服务端：`apps/server/src/` — `routes/`（auth、accounts、tasks、runs、schedules、notifications、system）、`services/`（auth、accounts、task-settings、runs、scheduler、notifications、points、overview、settings）、`tasks/`（catalog、live-runtime、types）、`db/`、`lib/`。
- 前端：`apps/web/src/` — AppShell、Overview、Accounts/AccountDetail、Tasks、Schedules、Runs/RunDetail、Points、Notifications、Settings、Auth、AccountDialog、NotificationDialog、RunDialog。
- E2E：`scripts/e2e.mjs` + `scripts/e2e-server.mts`（测试用 `FakeLiveRuntime`，不访问 Microsoft）。

## 3. 数据与生命周期

数据目录默认 `./data`：`rewards.db`（WAL）、`master.key`（0600）、`profiles/<accountId>/`。启动时自动迁移 schema、补齐账号任务默认行、恢复遗留 running 运行（置 failed）并继续 queued 运行、重建 cron。

表：`users`、`sessions`、`accounts`、`account_tasks`、`schedules`、`runs`、`run_steps`、`logs`、`points_snapshots`、`completions`、`notification_channels`、`app_settings`。数据库 snake_case，API camelCase。

- 旧版 `app_settings.mode` 键在设置保存时清理；接口不再读取或返回 `mode`。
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

- `TaskMeta` 含 `liveSupport: 'full' | 'partial' | 'unsupported'` 与 `liveNote`（字段名为兼容保留；界面展示为「已适配 / 部分支持 / 未适配」）。
- 每个账号独立启停与配置；`PUT /api/accounts/:accountId/tasks/:taskId`。
- 每日完成口径：按账号时区；当天已有 `success` 的任务再次运行标记 `skipped`，不重复执行/加积分；`partial`/`failed` 不记完成。
- 旧默认 `rewards.search.desktopCount` 30/20 自动迁移为 1；启动时为已有账号补齐新增任务行。

## 7. 运行与状态机

- `POST /api/runs`：`{accountId, taskIds?, trigger?}`；账号互斥，同一账号同时仅一个活动运行；最多 `maxConcurrency` 个账号并发。`GET /api/runs?accountId=&limit=`。
- 状态：`queued → running → succeeded | partial | failed | needs_human | cancelled`。
- 未连接/需人工账号：所有步骤 `skipped`，运行 `needs_human`，`needsHumanReason` 说明原因；不启动浏览器。
- 执行前为每项任务建 `run_steps`（`queued`）；运行器逐项执行并写日志；成功后写 `completions`（按账号+任务+日期唯一）并累加积分；结束写 `points_snapshots`（source=`run`）并广播通知。
- 取消：queued 直接 cancelled；running 通过 AbortSignal 中断，剩余步骤 cancelled。重试创建新运行（trigger=`retry`）。重启中断的 running 置 failed，queued 继续。
- `GET /api/runs/:id` 返回 `{run, steps, logs}`；`GET /api/runs/:id/stream` 为 SSE，每次发送完整快照，终态发送 `done` 后关闭。

## 8. 计划与调度

`GET/POST /api/schedules`、`PATCH/DELETE /api/schedules/:id`、`POST /api/schedules/:id/trigger`。字段：`name, cronExpr, timezone, enabled, accountIds[], taskIds[]`；`nextRunAt` 由 croner 计算。到点只对已连接且启用的目标账号排队；任务为空时用账号已启用任务。支持立即触发并返回 `{queued, skipped}`。

## 9. 通知

- 类型（14）：`serverchan, pushplus, wecom, dingtalk, feishu, bark, ntfy, gotify, pushdeer, telegram, discord, slack, email, webhook`。
- 事件：`run.succeeded, run.partial, run.failed, run.needs_human`；默认订阅后三者。`run.finished` 不存在；终态运行结束时 `notifyRunFinished` 按事件筛选已启用渠道并异步投递（`Promise.allSettled`，失败只记日志）。
- 配置字段（必填除注明可选外）：见 README「通知渠道」表；`dingtalk.secret`、`feishu.secret`、`bark.serverUrl`、`ntfy.serverUrl`、`ntfy.token`、`pushdeer.serverUrl` 可选。
- `validateConfig` 逐渠道校验：必填、URL http(s)、邮箱、端口 1–65535；`configuredFields` 只返回非空字段名。更新时同类型合并旧配置（留空保留），更换类型不沿用旧配置。
- 投递：8 秒超时（SMTP 15 秒）；Webhook JSON `{event,title,text,timestamp}`；Server酱表单、PushPlus/企业微信/钉钉/飞书/Bark/ntfy/Gotify/PushDeer/Telegram/Discord/Slack 各自协议；钉钉加签、飞书签名；SMTP 通过 nodemailer（465 隐式 SSL，587/25 STARTTLS）。非 2xx 或业务错误码失败；`POST /api/notifications/:id/test` 返回 200/502 错误体。
- 创建/更新/删除/列表均不返回配置明文。

## 10. 设置

- `GET /api/settings` → `{timezone, maxConcurrency, version, user:{username}, stats:{accounts,runs,schedules}, liveDesktopUrl}`；无 `mode` / `demoSeedAvailable`。
- `PATCH /api/settings`：`{timezone?, maxConcurrency?}`；时区须为 IANA 时区，并发 1–4。保存时清理旧 `mode` 键。计划时区独立，不随默认时区修改。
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
- 响应式：桌面侧栏、移动抽屉；390px 无横向溢出；支持空状态、骨架、错误重试、toast、键盘焦点。

## 13. 测试与构建

- `pnpm typecheck`：contracts/server/web 严格检查。
- `pnpm test`：Vitest 8 文件 / 31 项；`createTestApp` 注入 `FakeLiveRuntime`（`tests/fake-live-runtime.ts`）模拟 5 任务成功/跳过/取消，不访问网络；通知测试用本地 HTTP capture server、mock fetch 与 nodemailer spy。
- `pnpm build`：服务端 tsc + 前端 Vite 生产构建。
- `pnpm e2e`：先 build；启动 `scripts/e2e-server.mts`（`FakeLiveRuntime`）与临时 DATA_DIR，并设置 E2E 用 `LIVE_DESKTOP_URL`（本地假 noVNC 页面）；覆盖 setup → 空态 → 加账号/连接时自动打开远程桌面标签页/重新登录复用标签页/运行/重试 → 多账号概览 → 主要页面/任务抽屉 → 通知 14 渠道与 Webhook/Server酱 → 计划触发通知 → 设置 → 移动端 → 改密/登录 → console/5xx 检查。
- 生产入口 `apps/server/src/index.ts` 始终构造 `PlaywrightLiveRuntime`；`BuildApplicationOptions.liveRuntime` 仅供测试注入。

## 14. 已知限制

- 真实 Rewards 页面/选择器可能改版；账号资格、地区、验证码/二次验证会导致失败或需人工；不绕过风控。
- 移动应用签到（Bing 手机 App 专属）与 Edge 激活无法由桌面 Chromium 完成；TOTP 不自动生成；无失败截图。
- 外部通知渠道真实投递未在自动化中验证；不内置通知重试队列；SMTP 依赖服务商。
- 无多用户/RBAC、无内置 TLS、无独立 worker；重启中断 running；`expired` 状态保留未用。
- Docker 已验证 `linux/arm64`；其它架构、HTTPS 反代与 noVNC 反代未实测。
