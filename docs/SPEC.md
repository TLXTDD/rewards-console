# Rewards Console — v1 设计规格

> 状态：v1 已实现并经演示模式端到端验收；本文件保留为设计依据，实施偏差与边界见文末 §10。  
> 日期：2026-12-20  
> 范围：全栈自研的 Microsoft Rewards 任务管理台，单管理员、自托管。

## 1. 目标与非目标

### 目标

一套可以每天打开、知道「今天哪些账号完成了、哪些需要我处理」的 Web 管理台：

1. 单管理员账号，首次启动在浏览器中完成初始化。
2. 管理多个 Microsoft Rewards 账号：启用/停用、会话状态、积分、手动登录入口、凭证管理。
3. 管理任务与计划：查看任务目录，为每个账号开关任务和配置参数；按 cron + 时区自动执行，也可以一键立即运行。
4. 运行可观察：步骤时间线、实时日志、失败原因、结果汇总；可取消、可重试。
5. 积分快照与趋势、通知渠道、系统设置。
6. **演示模式**：不访问 Microsoft，使用自研的演示驱动完整走通运行、日志、积分与调度，方便无账号评估界面。
7. **真实模式**：用 Playwright Chromium 持久化 profile 执行真实站点任务；登录可在本机桌面弹出窗口，或（Docker 部署）在 noVNC 远程桌面中手动完成。

### 非目标（v1 不做）

- 多用户、多租户、权限体系。
- 插件市场、在线上传或执行任意脚本。
- Redis、消息队列、微服务、多机调度。
- 验证码识别/绕过、指纹伪装、代理轮换、规避风控。
- 保证一定获得积分；站点改版导致的失败必须如实显示。

### 风险边界

自动完成任务可能违反 Microsoft Rewards 使用条款并导致账号限制。管理台在界面中说明该风险；登录失效、二次验证或人机校验一律进入 `needs_human`，交由用户在本机浏览器中处理。

## 2. 技术栈与仓库形态

- Node.js ≥ 24，pnpm workspace，全部 TypeScript。
- `apps/web`：React 19、React Router、TanStack Query、Vite；独立编写的 CSS 设计系统与 SVG 图表；图标使用 `lucide-react`。
- `apps/server`：Fastify、`@fastify/cookie`、`@fastify/static`、Zod 校验、`better-sqlite3`、`croner`、`tsx`。
- `packages/contracts`：前后端共享的 TypeScript 类型与 Zod 输入 schema。
- 测试：Vitest（服务端单元/集成）、Playwright 浏览器冒烟（UI）。

```text
rewards-console/
├─ apps/server
│  ├─ src/{index,app,config}.ts
│  ├─ src/db/{database,migrations,queries}.ts
│  ├─ src/lib/{crypto,time,errors,event-bus}.ts
│  ├─ src/services/{auth,accounts,tasks,runs,scheduler,notifications,points,demo-seed,settings,live-login}.ts
│  ├─ src/tasks/{catalog,demo-executor,live-executor}.ts
│  └─ src/routes/*
├─ apps/web
│  └─ src/{main,App,styles.css,pages/*,components/*,lib/*}
├─ packages/contracts
├─ docs
├─ Dockerfile
├─ compose.yaml
└─ data/                # 运行时数据，gitignored
```

### 部署形态

- 单个 Node 服务：Fastify API + 调度器 + 运行管理器。v1 的所有运行在同一个 Node 进程内异步执行，**没有子进程或容器级隔离**；进程崩溃时遗留的 `running` 会被标记为 `interrupted`，已排队的运行在重启后继续。更强隔离留待后续版本。
- 生产模式由 Fastify 托管 `apps/web/dist` 静态文件，SPA fallback 到 `index.html`。
- 默认端口 `4310`，默认只监听 `127.0.0.1`；Docker 内监听 `0.0.0.0`，Compose 映射到宿主 `127.0.0.1:4310`。Docker Compose 默认另将 noVNC 远程登录桌面映射到宿主 `127.0.0.1:6080`（无密码，远程主机用 SSH 隧道访问；见 `docs/DOCKER.md`）。正式公网使用 HTTPS 反向代理。
- 数据目录 `./data`：`rewards.db`（以及 SQLite WAL/SHM 文件）、`master.key`；真实模式完成登录后会创建 `profiles/`。v1 没有独立 `artifacts/` 目录或失败截图存储。

## 3. 数据模型（SQLite，WAL）

连接时执行 `PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;`。时间统一以 UTC ISO 字符串保存，展示由前端按本地时区格式化。

| 表 | 关键列 | 说明 |
|---|---|---|
| `users` | id, username UNIQUE, password_hash, created_at, updated_at | 单管理员。`password_hash` 为 scrypt 格式 |
| `sessions` | token_hash PK, user_id FK, created_at, expires_at, last_seen_at | 只存随机会话令牌的 SHA-256，不下发数据库值 |
| `accounts` | id, name, email, locale, timezone, enabled, password_enc, totp_secret_enc, notes, session_state, session_message, session_checked_at, last_run_at, points, lifetime_points, points_updated_at, created_at, updated_at | `*_enc` 为 AES-256-GCM 密文。API 只返回 `hasPassword` / `hasTotp` |
| `account_tasks` | account_id, task_id, enabled, config_json, updated_at, PK(account_id,task_id) | 每个账号的任务开关与 JSON 配置 |
| `schedules` | id, name, cron_expr, timezone, enabled, account_ids_json, task_ids_json, last_run_at, created_at, updated_at | 空数组分别表示「所有启用账号」「这些账号各自启用的任务」 |
| `runs` | id, account_id, trigger, status, schedule_id, task_ids_json, created_at, started_at, finished_at, error, summary, needs_human_reason | `trigger`: manual/schedule/retry |
| `run_steps` | id, run_id, task_id, task_name, position, status, started_at, finished_at, message, detail_json | UNIQUE(run_id, position) |
| `logs` | id AUTOINCREMENT, run_id, ts, level, message, data_json | 供运行详情和 SSE 查询 |
| `points_snapshots` | id AUTOINCREMENT, account_id, captured_at, available, lifetime, source | 趋势与积分历史 |
| `completions` | account_id, task_id, day_key, status, run_id, created_at, PK(account_id,task_id,day_key) | 幂等凭据；仅 success 阻止当天再次执行 |
| `notification_channels` | id, name, type, enabled, events_json, config_enc, created_at, updated_at | 配置整体加密，列表不回传配置值 |
| `app_settings` | key PK, value | JSON 值：`mode`、`timezone`、`maxConcurrency` |
| `meta` | key PK, value | schema 版本等内部状态 |

索引：`runs(account_id, created_at)`, `runs(status, created_at)`, `logs(run_id, id)`, `points_snapshots(account_id, captured_at)`。

### 会话状态

`accounts.session_state`: `unlinked`（待登录）/ `connected`（已连接）/ `needs_human`（需人工处理）/ `expired`（已过期）。  
v1 运行中只有 `unlinked`、`connected`、`needs_human` 三种状态会被写入；`expired` 保留在类型与 CHECK 中。真实模式登录成功后置为 `connected`；运行中遇校验或登录失效置为 `needs_human` 并填入 `session_message`。

### 演示模式与真实模式

- 设置项 `mode`: `demo | live`，默认 `demo`。顶部持久显示模式徽标，demo 时显示明确横幅「演示模式：任务不会访问 Microsoft，积分与结果为模拟」。
- `demo`：自研演示执行器在本机模拟步骤、耗时与积分；不启动浏览器、不访问网络，当前运行不做失败注入。演示数据中的历史失败仅用于展示界面状态。
- `live`：LiveDriver 用 Playwright `launchPersistentContext` 打开 `data/profiles/<accountId>` 的 Chromium profile；登录窗口可弹出在本机桌面（Node 运行）或 noVNC 远程桌面（Docker）。若账号保存了密码，连接时会尝试自动填写并提交 Microsoft 登录表单；验证码、二次验证或自动填写失败时由人工在 Chromium 中完成。登录状态与可用积分从 Rewards 面板 DOM 的「可用积分 / Available points」读取（2026-12 起新版 Next.js 面板；旧 `/api/getuserinfo` 已不可用）。真实任务适配器按 2026-12 新版 Rewards 调整（**实验性、部分实现**）：`session.check` 读取积分；`rewards.daily` 点击每日活动卡片；`rewards.search` 通过「立即搜索」执行默认 1 次必应搜索并核对「搜索 1/1」；`rewards.activities` 核对并补做网页可完成的活动进度（移动应用签到是 Bing 手机 App 专属，网页「立即签入」只跳转 App 下载页；Edge 激活也需手动）；`rewards.dailyTasks` 完成「日常任务」区域的搜索、测验与拼图卡片并核对 n/40 进度。v1 不保存失败截图；已在本机真实 Microsoft 账号上验证登录、每日活动、搜索打卡、活动进度读取与日常任务。
- **任何模式切换**（demo→live 或 live→demo）都会清空所有账号的会话状态为 `unlinked`，并提示必须重新连接；不是只在进入 live 时重置。
- demo 模式可以一键载入演示数据（仅在还没有任何账号时）：3 个示例账号、30 天积分快照、若干历史运行、2 个启用计划。演示账号邮箱使用 `@example.com`。

## 4. 任务目录与执行

### 任务目录（v1，全部自研）

| id | 名称 | 配置 | 演示积分/说明 |
|---|---|---|---|
| `session.check` | 会话体检 | 无 | 检查登录态；also is the first task, no points |
| `rewards.daily` | 每日活动 | 无 | +30（演示，3 个 +10 活动卡片） |
| `rewards.search` | 必应搜索打卡 | `desktopCount` 0–50 默认 **1** | 每次 3 分（演示估算；默认 3） |
| `rewards.activities` | 活动与连续打卡 | 无 | +30（演示） |
| `rewards.dailyTasks` | 日常任务 | 无 | +40（演示，搜索/测验/拼图卡片） |

任务由代码注册。目录 API 返回 `id/name/short/description/category/configFields/defaultConfig/defaultEnabled`。配置字段描述 `{key,label,type:'number'|'boolean'|'text',defaultValue,min,max,help}`，前端动态渲染。

### TaskResult

```ts
type TaskResult =
  | { status: 'success' | 'partial'; message: string; pointsEarned?: number; detail?: JsonValue }
  | { status: 'failed'; code: string; message: string; detail?: JsonValue }
  | { status: 'needs_human'; reason: 'login' | 'challenge' | 'unknown'; message: string }
```

执行上下文只暴露：账号公开字段、任务配置、logger（写 run log + SSE）、signal、读取/写入当前账号的受限服务。任务不接触数据库连接、不返回任意 HTML。

### 运行状态机

- Run: `queued → running → succeeded | partial | failed | needs_human | cancelled | interrupted`
- Step: `queued → running → success | partial | skipped | failed | needs_human | cancelled`
- 同一账号同一时刻最多一个 `queued` 或 `running` run（API 409 `ACCOUNT_BUSY`）。
- 入队时解析 task ids：请求没给就用该账号启用的任务；没有可执行任务则 400。
- 执行前检查 `accounts.session_state === connected` 且 `enabled = true`；不满足时 run 立即进入 `needs_human`（不执行任务）。
- 逐任务执行。某任务当天已有 `completions.status='success'` 则步骤记 `skipped`，不调用执行器。
- `needs_human` 后停止后续任务，剩余步骤 `cancelled` 或 `skipped` 并记录原因，账号会话状态改为 `needs_human`，该账号不再被计划选中。
- `failed` 不阻止后续任务；最终有成功也有失败 → run `partial`，全部失败 → `failed`。
- 成功结果写入 `completions(day_key)`；day_key 按账号时区 `YYYY-MM-DD` 计算。
- 每步结果里的 `pointsEarned` 累加到 account.points 与 lifetime_points；每轮结束写一条积分快照。
- 每个 step 和 run 状态改变、每条日志写入都发布事件，SSE 连接实时看到。
- 取消：queued 直接 cancelled；running 通过 AbortSignal 通知当前任务，剩余步骤 cancelled，run cancelled。
- 启动恢复：上次进程遗留的 `running` 改为 `interrupted`（error 说明），`queued` 继续排队调度。`step` 中 running 也改为 cancelled。
- 重试：按原 run 的账号与任务创建一个 trigger=`retry` 的新 run。

### 调度

- 每条 schedule 用 `croner` 注册 cron + IANA timezone；保存/修改/启停/删除后重建该条定时器。
- 触发时解析账号（空数组 = 所有启用账号），逐账号解析任务（指定则使用指定，否则账号已启用任务），调用 run manager 入队；账号忙碌则跳过该次触发并写应用日志。
- 不允许过去或无下一次触发的表达式。API 的 schedule DTO 返回由 croner 即时计算的 `nextRunAt`、`lastRunAt`。
- `POST /api/schedules/:id/trigger` 与定时触发相同，不改变下一次触发时间。

### 调度器与 API 生命周期

- `buildApplication(options)` 返回 `{ app, ctx }`，测试可以传入临时 dataDir 和 `demoDelayMs`，关闭时停止 croner、释放 DB、取消活动 run。
- `index.ts` 读取端口/主机/数据目录，加载 `.env`，调用 buildApplication 并 listen。

## 5. HTTP API

统一返回 JSON（SSE 除外）。错误响应：

```json
{ "error": { "code": "ACCOUNT_BUSY", "message": "该账号已有运行中的任务" } }
```

除 `/api/health` 与 `/api/auth/{status,setup,login}` 外，所有 `/api/*` 必须通过会话 Cookie；失败 401。修改类请求校验 Origin（若存在）与 Host 一致。登录有简单失败冷却。密码输入经过 Zod 长度校验。

### 认证

- `GET /api/auth/status` → `{setupRequired, authenticated, user?}`（公开）
- `POST /api/auth/setup` `{username, password}` → 仅首次，创建管理员并写 Cookie
- `POST /api/auth/login` `{username, password}` → 写 Cookie
- `POST /api/auth/logout`
- `POST /api/auth/password` `{currentPassword, newPassword}`

Cookie 名 `rc_session`，HttpOnly、SameSite=Lax、Path=/、7 天；`COOKIE_SECURE=true` 时 Secure。

### 账号

- `GET /api/accounts` → Account[]
- `POST /api/accounts` `{name,email,locale?,timezone?,enabled?,password?,totpSecret?,notes?}` → Account（默认给所有任务建 account_tasks 行）
- `GET /api/accounts/:id` → `{account, tasks, recentRuns, taskSummary}` 或直接两类组合，前端可自己组装；实现可返回 Account 详情加 tasks/runs。
- `PATCH /api/accounts/:id` → 部分字段；密码/totp 留空不修改
- `DELETE /api/accounts/:id` → 有活动 run 时 409
- `POST /api/accounts/:id/connect` → demo: 立即置 connected；live: 尝试启动本机登录浏览器，返回 `{account, login?: {status, message}}`
- `POST /api/accounts/:id/disconnect` → 会话置 unlinked，清登录/校验消息
- `PUT /api/accounts/:accountId/tasks/:taskId` `{enabled?, config?}` → 校验后保存，返回该任务的账号配置
- Account DTO 包含：`id,name,email,locale,timezone,enabled,notes,sessionState,sessionMessage,sessionCheckedAt,lastRunAt,points,lifetimePoints,pointsUpdatedAt,hasPassword,hasTotp,createdAt,updatedAt,enabledTaskCount`

### 任务、概览

- `GET /api/tasks` → `{tasks: (TaskMeta & {accountSettings: [{accountId,enabled,config}]})[]}`
- `GET /api/overview` → 以下聚合：
  - `{totalPoints, totalLifetimePoints, accountCount, connectedCount, needsHumanCount}`
  - `today: {runCount, succeeded, failed, needsHuman}`
  - `successRate7d`（0–100，成功/完成，排除取消与中断）
  - `nextSchedule: {id,name,nextRunAt}|null`
  - `attention: [{accountId,name,sessionState,sessionMessage}]`
  - `recentRuns: RunSummary[]`
  - `todayByAccount: [{accountId,name,sessionState, enabledTaskCount, completedTaskIds, lastRun:{status,finishedAt}|null}]`
  - 时间日界按设置 timezone。

### 计划

- `GET /api/schedules` → Schedule[]（含 nextRunAt）
- `POST /api/schedules` `{name, cronExpr, timezone, enabled?, accountIds?, taskIds?}`
- `PATCH /api/schedules/:id` 同字段部分可选
- `DELETE /api/schedules/:id`
- `POST /api/schedules/:id/trigger` → `{queued: number, skipped: number}`

### 运行

- `GET /api/runs?accountId=&status=&limit=` → RunSummary[]（默认最近 60 条）
- `POST /api/runs` `{accountId, taskIds?}` → RunSummary；`trigger: manual`
- `GET /api/runs/:id` → `{run, steps, logs}`；步骤带 `taskName/status/times/message`
- `POST /api/runs/:id/cancel` → 更新后的 run；终态 run 返回 409
- `POST /api/runs/:id/retry` → 新 run
- `GET /api/runs/:id/stream` → `text/event-stream`，事件 `snapshot`/`update`/`done`，data 为 `{run, steps, logs}` 的 JSON。

### 积分

- `GET /api/points?days=30` → `{days,totalAvailable,totalLifetime,series:[{date,total}],accounts:[{accountId,name,points,lifetimePoints,pointsUpdatedAt,delta,sparkline:[{date,points}]}],recentSnapshots:[...]}`。按设置 timezone 的日期聚合每日最后一条；缺少快照的日期前向填充，从未取到积分不填。days 7/30/90。

### 通知

- 类型：`webhook | serverchan | pushplus | telegram`。配置字段都由服务端定义并要求非空：
  - webhook: url
  - serverchan: sendKey
  - pushplus: token
  - telegram: botToken, chatId
- 事件：`run.succeeded | run.partial | run.failed | run.needs_human`
- `GET /api/notifications` → 不含配置值，`{id,name,type,enabled,events,createdAt,updatedAt}`；另外可带 `lastTest...`（可选）。
- `POST /api/notifications` `{name,type,enabled?,events?,config}`；`PATCH/:id`（config 省略则不改，提供则与旧配置合并并校验）；`DELETE/:id`；`POST/:id/test` 发送测试。
- 任务/运行结束时按 event 异步派发；超时 8 秒，失败不改变运行状态。v1 不做投递历史与重试队列。
- 发送内容包含账号、状态、任务摘要、时间。

### 设置与演示数据

- `GET /api/settings` → `{mode,timezone,maxConcurrency,version,user:{username},stats:{accounts,runs,schedules}, demoSeedAvailable}`。
- `PATCH /api/settings` `{mode?,timezone?,maxConcurrency?}`；切换 mode（任一方向）时把账号会话重置为 unlinked；maxConcurrency 1–4；timezone 必须是合法 IANA 时区。
- `POST /api/demo/seed` → 仅在 demo 且无账号时成功：创建 3 个示例账号、30 天积分快照、历史运行/步骤/日志、2 个计划；返回 `{seeded:true, accounts:3}`。其它情况 409。
- `GET /api/health` 公开 → `{ok:true}`。

## 6. 加密与安全

- `data/master.key` 首次启动不存在时生成 32 随机字节（base64 存文件，chmod 0600）。测试允许传入密钥。
- `encryptSecret(plain)`：AES-256-GCM，随机 12 字节 IV，返回 `v1:<iv>:<tag>:<ciphertext>`（base64 分段）；`decryptSecret` 校验格式。
- 密码哈希：`crypto.scryptSync(password, salt, 64)`（N=16384, r=8, p=1），保存格式 `scrypt:16384:8:1:<saltHex>:<hashHex>`；验证用 timingSafeEqual。
- 会话 token 32 随机字节 base64url，只在 Set-Cookie 中出现；数据库存 SHA-256 hex。
- API 永不返回密码、TOTP 密钥、Cookie、通知配置明文。运行日志只记录业务消息。
- 所有写接口使用 Zod 校验；返回 400 `VALIDATION_ERROR`。不开放 shell/文件 API。
- 限制：登录失败 5 次后冷却 60 秒；演示模式限制 `demoSeed`；通知请求 http(s) URL 校验，超时。
- `.gitignore` 排除 `data/`、`.env`、构建产物、截图产物。

## 7. 前端体验规格

### 视觉方向

- 工作台而非营销页：暖灰纸面背景（`#f4f5ef`）、深松绿侧栏（`#13251d`）、荧光青柠点缀（`#c8f169`）、墨色文字。卡片细边 + 极轻阴影，16–20px 圆角。
- 侧栏品牌「Rewards Console / 奖励控制台」。顶栏：当前页面标题、模式徽标、`立即运行` 按钮、用户菜单（设置与安全 / 退出登录）。
- 使用系统中文无衬线字体；数字用等宽/大字号。动效克制（150–250ms），支持 `prefers-reduced-motion`。
- 自定义 SVG 面积折线图、迷你 sparkline；空状态、加载骨架、错误重试、toast 反馈齐备。
- 响应式：宽屏为固定侧栏（约 1000px 以下折叠）；≤1000px 侧栏变抽屉导航，账号表格在窄屏重排为卡片式行。所有可交互元素有可见 focus 样式，图标按钮有 aria-label。

### 路由

- `/setup` 初始化管理员（仅在 setupRequired 时）；`/login` 登录。
- `/` 概览；`/accounts` 账号管理；`/accounts/:id` 账号详情；`/tasks` 任务目录与账号任务配置；`/schedules` 计划；`/runs` 运行记录；`/runs/:id` 运行详情；`/points` 积分；`/notifications` 通知；`/settings` 设置。
- 未登录全部重定向 `/login`；已登录访问 `/login`or `/setup` 转 `/`。setup 完成后自动登录进入 `/`。

### 页面验收要点

| 页面 | 必须看见/可操作 |
|---|---|
| 概览 | 总积分、今天运行统计、7 天成功率、待处理账号、下次计划、今日账号完成情况、最近运行、积分趋势；「立即运行」弹出选择账号+任务并提交；demo 模式横幅明显 |
| 账号 | 搜索过滤；表格含头像字/邮箱/会话状态/积分/上次运行/启停；新增/编辑模态框（凭证写作后只显示已配置）；连接、断开、立即运行、删除（确认）；打开详情 |
| 账号详情 | 账号摘要、积分、任务清单（开关 + 配置 + 保存）、最近运行、连接入口、返回 |
| 任务 | 5 张任务卡（图标、名称、说明、启用账号数、参数概览）；打开任务抽屉切换各账号开关与配置并保存；无账号时引导去账号页 |
| 计划 | 计划列表 + 下次执行、启停、立即触发、编辑、删除；新建/编辑模态框含名称、cron 预设/自定义、时区、账号多选（全部）、任务多选（全部/指定）；显示人类可读描述，错误可见；空状态 CTA |
| 运行 | 状态筛选 + 列表；运行详情时间线、状态 badge、耗时、汇总、实时日志终端（SSE，自动滚动、暂停滚动）、失败信息、取消/重试；queued/running 实时更新；terminal 时停止连接 |
| 积分 | 总览卡、时间范围切换、主趋势图（hover 提示日期/分数）、各账号卡片和 sparkline、最近快照表；空状态 |
| 通知 | 渠道列表、启停、编辑、删除、发送测试；新增模态框（类型、名称、事件多选、字段由类型决定、敏感字段以密码框/留空不改）；测试结果可见；空状态 |
| 设置 | 演示/真实模式切换（明确风险说明和会话重置提示 + 确认）、时区、最大并发保存；管理员信息、修改密码；版本/数据说明；首次 demo 的载入演示数据入口如尚未有账号 |
| 登录/初始化 | 自研视觉的居中卡片；setup 需要用户名、密码、确认密码；错误提示；密码最短 8 位 |

### 数据刷新

- React Query：keys 以资源命名；主要写操作后 invalidate 相关页面数据。
- 概览/运行列表每 4–6 秒刷新；运行详情页用 SSE 驱动当前 run，断线回退到 React Query 8 秒拉取并显示连接状态。
- 全局「立即运行」按钮打开同一个 RunDialog，允许选择账号（可多选）与任务（默认账号已启用任务），提交后逐个 POST `/api/runs`；部分失败时展示原因。
- Toast：成功/失败短反馈，最长 4 秒，aria-live polite。

## 8. 验收与测试

### 服务端自动化（Vitest）

- `auth`：setup 幂等限制、登录错误、cookie 清理、401、修改密码。
- `crypto`：AES-GCM 往返；错误密钥失败；密码哈希校验；DB 中不出现明文密码或 TOTP（文件字节扫描）。
- `runs`：排队→成功、积分更新与快照、第二次运行全部 skipped、`needs_human` 账号、取消、重试、运行详情。
- `schedules`：cron 校验、nextRunAt、trigger 生成 run、忙碌账号不计入 queued。
- `settings`：mode 切换会重置会话；非法 timezone 拒绝；overview/points 聚合合理。
- `notifications`：配置不回传；测试用本地 mock HTTP server 验证请求体；启用事件过滤。
- 测试使用临时数据目录、`demoDelayMs` 很小；不访问外网。

### 前端与端到端

- `pnpm typecheck`、`pnpm test`、`pnpm build` 全绿。
- Playwright 冒烟：首次 setup → 概览空态 → 载入演示数据 → 各页面可见且无 console error → 立即运行一次并看到新 run 成功/跳过 → 打开运行详情看到日志 → 新建账号并模拟连接 → 退出/登录。
- 用桌面 1440 与移动 390 宽度截图检查布局；确认「演示模式」横幅、空状态与列表状态都可见。
- 截图文件不作为产品数据。

### 真实模式限制

live 适配器和本机登录需要真实 Microsoft 账号 + GUI 环境，CI 无法验证。界面与 README 明确说明其为实验性：不在无账号情况下宣称 live 已通过验证；如果 live 适配未完整实现，要用明确错误显示而不是伪装成功。

## 9. 已知风险与后续

- 站点改版导致 live 适配器选择器失效：独立 live 适配层、明确失败信息与日志、快速失败；v1 尚未实现失败截图。
- 演示数据与真实数据混淆：demo 横幅常驻，切换模式重置会话；账号来源不区分但模式全局。
- 计划冲突/重复：账号级互斥 + 每日完成幂等约束。
- 数据丢失：SQLite WAL；v1 README 给出备份 data 目录与主密钥的方法。
- 后续候选：PostgreSQL/独立 worker、更多 live 活动、投递历史、备份导出、第二管理员——等真实使用需要再设计。

## 10. 交付实现对照（2026-12-20）

本节记录实际交付与上文原始设计之间的差异；以本节、README 与源码为准。

1. **真实模式按 2026-12 新版 Rewards 适配**：`live-runtime.ts` 使用 Playwright 持久化 profile；有头登录入口（轮询登录态）与自动填写已可用。`session.check` 读取面板积分；`rewards.daily` 点击「每日活动」中未完成的 +10 卡片并核对进度；`rewards.search` 通过「立即搜索」执行 1 次必应搜索并核对「搜索 1/1」，已完成则跳过（进度更新可能延迟，未确认时返回 `partial`）；`rewards.activities` 读取「活动」/「连续打卡任务」进度并补做必应搜索与每日活动，移动应用签到（Bing 手机 App 专属，网页无签到入口）、Edge 激活明确列为手动；`rewards.dailyTasks` 读取「日常任务 n/40」并完成搜索、测验、拼图卡片。2026-12-22 已在用户真实 Microsoft 账号（两个账号）验证登录、每日活动到账、搜索进度 0/1→1/1、活动进度读取与日常任务 15/40→40/40。本机运行时登录窗口直接弹出；Docker 部署时通过 Xvfb + noVNC 远程桌面显示（见第 7 条）。保存的登录密码用于连接时的自动填写尝试（`LIVE_AUTO_LOGIN`，默认开启）；登录成功以从 Rewards 面板 DOM 解析出的「可用积分」为准（旧 `/api/getuserinfo` 在 2026-12 已重定向到登录页，不能再用）。
2. **没有截图/artifacts**：v1 不保存运行截图，也没有独立 `artifacts/` 目录；排查依赖步骤消息、结构化 detail 与日志。`data/` 运行时包含 `rewards.db`、`master.key`，live 登录会创建 `profiles/`。
3. **运行执行器是进程内异步**：`RunManager` 与 HTTP 服务共享 Node 进程。重启会把遗留 `running` 标记为 `interrupted`，`queued` 会继续；没有 worker 子进程或独立队列。
4. **模式切换重置方向**：任一 mode 变化都会重置全部账号会话为 `unlinked`，并写入重新连接提示。
5. **契约在此前类型上的补充**：
   - `TaskMeta` 额外包含 `liveSupport: 'full' | 'partial' | 'unsupported'` 与 `liveNote?: string`；
   - `AccountTaskSetting` 额外包含 `taskId`；
   - `/api/accounts/:id` 实际返回 `{account, tasks, recentRuns}`；
   - `POST /api/accounts/:id/connect` 返回 `{account, message}`（demo 立即 connected；live 启动有头登录窗口后返回提示，Docker 部署的提示会带 noVNC 地址）；
   - `/api/runs` 的触发类型字段名为 `trigger`；`/api/overview` 的 `today` 额外包含 `partial`；
   - `/api/settings` 的 `stats` 包含 `{accounts, runs, schedules}`，`version` 为应用版本，`liveDesktopUrl` 为配置的远程桌面（noVNC）地址或 `null`；`/api/health` 返回 `{ok, version}`；
   - `PUT /api/accounts/:accountId/tasks/:taskId` 返回 `AccountTaskSetting`（含 `taskId`）。
6. **其他实际取舍**：
   - 账号保存的密码会在真实模式连接时自动尝试填写并提交 Microsoft 登录表单（`LIVE_AUTO_LOGIN=false` 可关闭），验证码、二次验证或自动填写失败时由人工处理；TOTP 密钥只做加密保存，v1 不会自动填写或生成二次验证码；
   - 通知 `config` 在 `PATCH` 时与旧配置合并；发送内容含账号、状态、摘要、原因和运行 ID；
   - 失败/部分失败的运行不写 `completions`，成功任务才会阻止当天重复执行；
   - 计划未单独记录每次触发的历史表，运行行通过 `schedule_id` 与 `trigger='schedule'` 关联；
   - 测试使用演示模式 + 本地模拟 Webhook，未向任何真实通知地址或 Microsoft 账号发送数据。
7. **Docker 中的真实模式登录（2026-12-21 增补）**：镜像内置 Playwright Chromium（有头 + Headless Shell）与 Xvfb/openbox/x11vnc/noVNC/websockify；`docker/entrypoint.sh` 先启动虚拟桌面，再启动应用。`LIVE_DESKTOP_URL` 经 `/api/settings` 暴露，真实模式下账号页、账号详情和设置页显示「打开远程登录桌面」链接与说明；`POST /api/accounts/:id/connect` 在容器中启动有头 Chromium 并返回带 noVNC 地址的提示；保存密码的账号会自动尝试填写/提交，验证码、二次验证或失败时手动完成；轮询从 Rewards 面板 DOM 读到可用积分后置为 `connected` 并同步积分。镜像默认以 `--no-sandbox --disable-dev-shm-usage --disable-gpu` 在容器内运行 Chromium；noVNC 无密码、默认只绑定宿主 `127.0.0.1:6080`，远程访问通过 SSH 隧道。真实登录已在本机用户的账号上验证（自动填写登录成功）；移动应用签到、Edge 激活仍需手动。
8. **已执行验收**：`pnpm typecheck`、`pnpm build`、服务端 Vitest 29 项（8 个文件）与 `pnpm e2e`（生产构建 + Playwright，演示数据流程）通过；桌面 1440px 与移动 390px 已截图检查且无横向溢出。Docker 部署（2026-12-21 补充）：`docker compose up -d --build` 实际构建并启动，带 `HEALTHCHECK` 达到 healthy；通过容器映射端口的浏览器流程（setup → 载入演示数据 → 连接小满 → 立即运行 → SSE 日志成功）通过；`down` 后重建容器数据与会话保留；按 `docs/DOCKER.md` 的流式 tar 备份/清卷恢复流程通过。Docker 内置 Chromium/noVNC 增补在独立项目验证：真实模式界面显示远程桌面链接、连接后 Chromium 在 Xvfb 中打开 Rewards 页面、noVNC 显示并可点击进入 Microsoft 登录页、无头 Chromium 可独立启动并渲染页面、容器可优雅停止与重启。登录检测与自动登录修复（2026-12-22）：复制已登录 profile 到独立 Docker 项目后点「连接账号」，约 3 秒内由 `unlinked` 变为 `connected`、积分同步为面板值（DOM 解析）；真实账号自动填写登录成功。新版 Rewards 任务适配（2026-12-22）：真实账号验证每日活动卡片点击（+10/张，进度 3/3）、必应搜索「立即搜索」入口（搜索 0/1→1/1）、活动进度读取与已完成项跳过；日常任务 15/40→40/40（搜索 +15、测验 +5、拼图 +5），0/0 账号正确跳过。详见 `docs/DOCKER.md` §9。未验证：其它 CPU 架构构建、HTTPS 反向代理示例、移动应用签到与 Edge 激活（网页不可完成）。
9. **2026-12 新版 Rewards 任务模型（2026-12-22）**：旧「每日签到」「活动与奖励」与 30 次搜索已不再匹配站点；`rewards.daily` 改为每日活动（+10 卡片，含搜索与测验链接）；`rewards.search` 默认 1 次并经「立即搜索」入口执行，旧 30/20 默认配置自动迁移为 1，面板已 1/1 时跳过；`rewards.activities` 改为「活动与连续打卡」：读取搜索/每日活动/移动应用进度，补做网页可完成项，移动应用签到与 Edge 激活列为手动；新增 `rewards.dailyTasks` 日常任务（搜索、测验、拼图卡片）。演示执行器与种子数据同步更新为默认 +103（30+3+30+40），已有账号启动时自动补齐新任务行。
