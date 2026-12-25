# Rewards Console · 奖励控制台

一个单管理员、自托管、**中英双语**的 **Microsoft Rewards 自动化控制台**：用 Playwright Chromium 在真实 Rewards 页面上完成每日活动、必应搜索打卡、日常任务与连续打卡进度核对；运行结果、积分快照、计划与通知都留在自己的机器上。

> **项目只有浏览器自动执行一种运行方式，没有演示/模拟模式。** 所有任务都会访问 `rewards.bing.com` / `bing.com`，需要先添加账号并在 Chromium 中完成 Microsoft 登录。站点适配是实验性的，遇到验证码、二次验证或页面改版时会如实失败或转人工处理；请先阅读[已知限制](#已知限制)。

## 截图

| 概览 | 运行详情 |
| --- | --- |
| ![概览](docs/screenshots/overview.png) | ![运行详情](docs/screenshots/run-detail.png) |

| 账号详情 | 任务目录 |
| --- | --- |
| ![账号详情](docs/screenshots/account-detail.png) | ![任务目录](docs/screenshots/tasks.png) |

| 计划（随机错峰） | 通知渠道 |
| --- | --- |
| ![计划](docs/screenshots/schedules.png) | ![通知](docs/screenshots/notifications.png) |

| 设置 | 移动端 |
| --- | --- |
| ![设置](docs/screenshots/settings.png) | <img src="docs/screenshots/mobile-overview.png" alt="移动端概览" width="300" /> |

> 截图来自 live-only 端到端测试（测试运行器代替 Chromium 访问 Microsoft，不包含真实账号数据）。

**English UI**（在登录页、设置页或右上角用户菜单切换语言；界面、任务说明、运行日志、摘要与通知一起切换）：

| English overview（empty state） | English task catalog |
| --- | --- |
| ![English empty overview](docs/screenshots/overview-en.png) | ![English task catalog](docs/screenshots/tasks-en.png) |

| English settings | English run details |
| --- | --- |
| ![English settings](docs/screenshots/settings-en.png) | ![English run details](docs/screenshots/run-detail-en.png) |

| English sign-in | English schedules（empty state） |
| --- | --- |
| ![English sign-in](docs/screenshots/login-en.png) | ![English schedules](docs/screenshots/schedules-en.png) |

## 能做什么

- **单管理员、自托管**：首次启动创建唯一管理员；HttpOnly 会话 Cookie；数据与密钥留在自己的数据目录。
- **中英双语（i18n）**：简体中文（默认）与 English；登录/初始化页即可切换，登录后可在「设置 → 界面语言」或右上角用户菜单切换；语言偏好保存在服务端 `app_settings.language`，其它浏览器登录后同步。全部页面、对话框、空态与错误提示，以及任务目录（名称/说明/配置项）、日期/数字/相对时间、cron 描述、运行日志与摘要、账号会话提示、合并通知正文/标题和邮件/SMTP 主题都有英文版本。历史运行与通知保留生成时的语言；切换后新产生的运行、任务说明和通知使用新语言。
- **账号管理**：多个 Rewards 账号；名称、邮箱、语言、账号时区、启停、备注、可选密码与 TOTP 密钥；状态 `待登录 / 已连接 / 需人工处理`；连接、断开、编辑、删除。
- **任务目录（5 个）**：会话体检、每日活动、必应搜索打卡、活动与连续打卡、日常任务；每个账号独立开关与配置。
- **运行**：立即运行（可选多个账号与指定任务）、按账号互斥排队、步骤时间线、SSE 实时日志、取消、重试；保留步骤、日志与结果摘要。
- **计划**：cron 预设或自定义表达式、独立时区、账号多选、任务多选；到点后每个账号在**随机错峰窗口**（默认 30 分钟，可设 0–180 分钟）内各自随机触发，避免所有账号同一时刻完成；支持启停、立即触发、编辑与删除。**计划运行中检测到登录失效且账号保存了密码时，会自动重新登录一次并重试当前任务**（验证码/二次验证/通行密钥仍需人工）。
- **概览与积分**：今日完成进度、7 天成功率、待处理账号、下次计划、最近运行；积分走势与每次运行后的快照。
- **通知（14 种渠道）**：Server酱、PushPlus、企业微信机器人、钉钉机器人、飞书机器人、Bark、ntfy、Gotify、PushDeer、Telegram、Discord、Slack、邮件（SMTP）与 Webhook。支持事件订阅、启停、发送测试；配置加密保存，接口与页面不回显密钥。计划触发或一次多账号「立即运行」会**合并成一条完成通知**，不再每个账号各发一遍。
- **登录辅助**：保存密码的账号在连接时自动尝试填写/提交 Microsoft 登录表单（可用 `LIVE_AUTO_LOGIN=false` 关闭）；若账号被导向「在 GitHub 上登录」页，会自动点「其他登录方法」→「使用密码」再填密码；验证码、二次验证或自动填写失败时回退手动。**计划运行中检测到登录失效且账号保存了密码时，会在后台自动重新登录一次并重试当前任务**（详见「计划与随机错峰」）。配置了 `LIVE_DESKTOP_URL` 时，点「连接 / 重新登录」会自动打开 noVNC 远程登录桌面，已打开则复用同一标签页；浏览器拦截弹窗时提示改用页面上的链接。
- **生产形态**：单个 Node 服务同时提供 API、SSE 与构建后的前端；Docker 镜像内置 Playwright Chromium、Xvfb 与 noVNC，可在 Docker 中通过远程桌面登录。

## 快速开始

### Docker 部署（推荐）

只需要 **Docker Engine 24+ 与 Docker Compose v2**：

```bash
cd rewards-console
docker compose up -d --build
```

等 `docker compose ps` 显示 `healthy` 后打开 **http://127.0.0.1:4310**。数据保存在命名卷 `rewards-console_rewards-data` 中，重建容器不会丢失；`docker compose down` 停止并移除容器（保留数据），**`docker compose down -v` 会删除全部数据**。

默认只监听宿主 `127.0.0.1:4310`；远程部署请走 HTTPS 反向代理并设置 `COOKIE_SECURE=true`。镜像内置 noVNC 远程登录桌面：点「连接」后会自动打开 **http://127.0.0.1:6080/vnc.html?autoconnect=true&resize=scale** 查看 Chromium 登录窗口（已打开则复用标签页；若弹窗被浏览器拦截，可用账号页/账号详情/设置页里的「打开远程登录桌面」链接）。完整部署、备份、升级、反向代理与排障见 **[Docker 部署指南](docs/DOCKER.md)**。

### 本地 Node 运行

要求：**Node.js 24 或更新**、**pnpm**（`packageManager` 为 `pnpm@12.30.1`），以及可显示登录窗口的图形桌面。

```bash
cd rewards-console
pnpm install
pnpm --filter @rewards-console/server exec playwright install chromium
pnpm build
pnpm start
```

打开 **http://127.0.0.1:4310**。默认数据目录为仓库下的 `data/`（已被 `.gitignore` 忽略）；端口、主机、数据目录等可通过 `.env` 修改（见[配置项](#配置项)）。停止服务用 `Ctrl+C`。

开发模式（可选）：

```bash
pnpm dev
# API 服务：  http://127.0.0.1:4310
# 前端界面：  http://127.0.0.1:5173  （Vite 开发服务器，/api 代理到 4310）
```

## 第一次打开

1. 首次访问会转到 `/setup`，创建管理员（用户名 + 至少 8 位密码）；之后访问 `/login` 登录。
   - 登录/初始化页卡片顶部有语言切换按钮（`English` / `中文`）；未登录时默认跟随浏览器语言（中文浏览器用简体中文，其它用 English），也可以手动切换。登录成功时会把当前语言同步到服务端设置。
   - 登录后在「设置 → 界面语言」或右上角用户菜单里的「切换到 English / 切换到中文」随时切换，界面立即更新，并影响之后生成的运行日志、摘要、任务说明和外发通知。
2. 在概览页点「添加第一个账号」，填写 Rewards 账号名称与 Microsoft 邮箱（可选保存登录密码与 TOTP 密钥）。
3. 进入账号详情，点「连接账号」：Chromium 会打开登录窗口；如果配置了远程登录桌面（Docker 部署默认如此），浏览器会**自动打开 noVNC 远程桌面标签页**（已打开则复用；被拦截时点页面上的「打开远程登录桌面」）。保存了密码的账号会自动尝试填写/提交；如果账号被导向「在 GitHub 上登录」提示页，会自动改走「其他登录方法 → 使用密码」。验证码、二次验证或自动填写失败时请手动完成。
4. 登录成功后服务端从 Rewards 面板读取「可用积分」，把账号改为「已连接」，关闭登录窗口。
5. 点「立即运行」，或到「计划」创建自动调度（默认带 30 分钟随机错峰窗口）；在「通知」中配置 Server酱、企业微信、钉钉等渠道，整批账号结束后会按事件发送一条合并通知。

## 任务目录

| 任务 | 配置 | 真实执行行为 |
| --- | --- | --- |
| `session.check` 会话体检 | 无 | 读取 Rewards 面板积分，确认登录态有效；通常作为第一个任务。 |
| `rewards.daily` 每日活动 | 无 | 点击面板「每日活动」中未完成的 +10 卡片（兼容搜索与测验链接），核对 `活动: n/3` 进度；已完成卡片自动跳过。 |
| `rewards.search` 必应搜索打卡 | `desktopCount` 0–50，默认 **1** | 经 Rewards「立即搜索」入口执行桌面搜索，核对 `搜索: 1/1`；今日已 1/1 时跳过。搜索进度更新可能延迟，首次未确认会返回 `partial`，稍后重跑会识别为已完成。 |
| `rewards.activities` 活动与连续打卡 | 无 | 读取「活动」/「连续打卡任务」进度，补做网页可完成的必应搜索与每日活动；移动应用签到、Edge 激活列为手动。 |
| `rewards.dailyTasks` 日常任务 | 无 | 点击「日常任务」中未完成的搜索、测验、拼图卡片，核对 `日常任务 n/40`；测验自动依次选择并查看结果，拼图打开页面等待计入；`0/0` 时跳过。 |

**每日完成口径**：每个账号按自己的时区计算「今天」。某任务当天已是 `success` 时，再次运行会标记为 `skipped`，不重复执行、不重复加积分；失败或部分完成不写入每日完成。

**真实站点边界**：

- 移动应用签到是 Bing 手机 App 专属：面板「立即签入」链接指向 `bingapp.microsoft.com` 的 App 下载页，网页端没有签到入口，桌面 Chromium 无法自动完成，需在 Bing 手机 App 内签到（每日 +5）。
- Edge 激活需在 Edge 浏览器中完成；TOTP 密钥仅加密保存，不会自动生成验证码。
- 不提供验证码绕过、指纹伪装或代理轮换；登录、验证与站点改版风险由使用者自行承担。

## 计划与随机错峰

- 计划用 cron 表达式 + 时区确定**基准时间**（例如每天 08:00）。新建或迁移后的计划默认 `randomWindowMinutes = 30`：到点后，每个已连接且启用的账号会在 `[基准时间, 基准时间 + 窗口]` 内各自随机取一个时间触发；窗口可在计划对话框 / API 中设为 `0–180` 分钟，`0` 表示不随机（同时触发，不推荐）。
- **每个账号时间不同**：同一批最多 100 个账号，按 SHA-256(种子 + 基准时间 + 账号) 分配到互不重叠的秒级时间槽，再在槽内随机取秒；账号越多也会尽量均匀分散。不同日期/基准时间的偏移重新随机；同一账号不会在同一批里重复。
- **时间可预览、可复现**：计划卡片展示「错峰 N 分钟」和各账号的「下次运行」时间（精确到秒，如 `08:01:39`、`08:17:55`），`nextRunAt` 是其中最早的时间。预览与实际触发使用同一算法；修改账号连接状态、修改计划或重启服务后以最新状态为准。
- **持久化待触发**：到基准时间后，每个账号的 `run_at` 写入 `scheduled_account_runs`；服务端每 500ms 扫描到点账号并入队。重启后会继续处理未到点/已到点的 pending 行；修改、停用或删除计划会取消尚未触发的账号；已入队的运行继续完成。
- **立即触发不等待随机窗口**：计划卡片上的「立即触发」会马上给当前已连接账号排队（仍记录为计划来源并共享同一批次）。自动 cron 触发才会按随机窗口错峰。
- 到点时再检查账号：已停用、`unlinked`（未连接/已断开）、未保存密码且待人工处理、或没有启用任务的账号会被跳过；若该批次还有其他账号运行，合并通知里会列出被跳过的账号与原因。保存密码且自动登录开启的 `needs_human` / `expired` 账号会尝试自动重新登录（见下）。
- **计划运行自动重新登录**（仅 `trigger=schedule` 的 cron 自动触发与计划「立即触发」；不带计划的「立即运行」与「重试」不会触发）：
  - **运行中掉登录**：任务打开 Rewards/执行中检测到登录失效（如被重定向到 Microsoft 登录页或面板提示登录）后，若账号保存了密码且未关闭自动登录，会记录日志、关闭当前运行浏览器，使用保存的密码在独立无头浏览器中自动重新登录（同样支持 GitHub 联合登录→其他登录方法→使用密码→保持登录）；成功并读到可用积分后重新打开运行会话，**重试当前任务**，随后继续后续任务。整次计划运行最多自动重新登录 **1 次**。
  - **到点前账号已是待人工/过期**：计划的可执行目标除已连接账号外，还包括 `needs_human` / `expired` 且保存了密码、自动登录开启的启用账号。它们会出现在计划预览与各账号下次时间里，到点正常入队并在任务开始前先自动重新登录；成功则继续本轮任务。`unlinked`（未连接/主动断开）、未保存密码或 `LIVE_AUTO_LOGIN=false` 的账号仍不会自动登录。需要手动连接的 `needs_human` 账号仍会出现在下一次计划中，每次计划最多尝试一次。
  - **失败回退**：遇到验证码、二次验证、通行密钥、账号/密码错误、登录窗口占用或约 45 秒内未读到已登录面板时，会把原因写入运行日志并转为 `needs_human`（不会反复尝试或绕过验证）；TOTP 不会自动生成。成功或失败均不会额外发送通知，仍按整个计划的批次在全部账号结束后合并发一条；失败原因会出现在合并通知里。

![计划运行中检测到登录失效：自动重新登录并重试当前任务，日志完整记录（E2E 测试运行器）](docs/screenshots/auto-relogin-run.png)

> 截图来自 E2E 测试运行器（模拟一次任务执行前掉登录）；真实环境会使用保存的密码在 Rewards 登录页自动完成登录，遇验证码/二次验证转人工。

## 通知渠道

在「通知」页添加渠道，选择要订阅的事件（运行成功 / 部分完成 / 运行失败 / 需要人工处理），保存后可点「发送测试」。通知由服务端在运行结束后异步发送，最多等待约 8 秒（SMTP 为 15 秒），不会改变运行结果。

**统一通知规则**：计划自动触发、计划「立即触发」、以及一次多账号「立即运行」共享一个批次（`run_batches`）。服务端会等该批次所有账号都结束（运行成功/部分完成/失败/需人工/取消/被跳过/中断）后，**每个通知渠道只发一条合并消息**，标题类似「Rewards Console · 运行成功 · 2 个账号」，正文包含批次名、汇总计数和每个账号的状态/摘要/原因；不会再每个账号单独推一遍。单个账号的立即运行与重试仍是一条运行一条通知。批次混合状态时事件集合会合并（如成功+失败），渠道只要订阅了其中任一事件就会收到一条；没有可通知事件（全部取消/跳过）时不发消息。

| 渠道 | 必填配置 | 可选配置 |
| --- | --- | --- |
| Server酱 | `sendKey` | — |
| PushPlus | `token` | — |
| 企业微信机器人 | `webhookUrl` | — |
| 钉钉机器人 | `webhookUrl` | `secret`（加签；关键词模式请把关键词设为 Rewards） |
| 飞书机器人 | `webhookUrl` | `secret`（签名校验） |
| Bark | `key` | `serverUrl`（默认 `https://api.day.app`） |
| ntfy | `topic` | `serverUrl`、`token` |
| Gotify | `serverUrl`、`appToken` | — |
| PushDeer | `pushkey` | `serverUrl`（默认 `https://api2.pushdeer.com`） |
| Telegram | `botToken`、`chatId` | — |
| Discord | `webhookUrl` | — |
| Slack | `webhookUrl` | — |
| 邮件（SMTP） | `host`、`port`、`user`、`pass`、`from`、`to` | — |
| Webhook | `url`（HTTP(S)） | — |

- 所有渠道配置使用主密钥加密保存；接口只返回 `configuredFields`（字段名），不会回显密钥或 URL 值。
- Webhook 会以 JSON POST 发送 `{ event, title, text, timestamp }`；其它渠道按各自协议发送 Markdown/文本消息。
- SMTP 端口 465 使用隐式 SSL，587/25 使用 STARTTLS（由 nodemailer 协商）；`to` 可填写多个以逗号分隔的地址。
- 通知投递失败会记录到服务端日志，不会阻断运行。测试通知的标题为「Rewards Console 测试通知」。
- 订阅事件按批次中出现的运行事件匹配；Webhook 的 `event` 字段在混合批次里取整体结论（如 `run.partial`），具体每个账号结果见 `text`。

## 数据、备份与恢复

运行时数据都在数据目录（默认 `./data/`）：

- `rewards.db` 及 SQLite WAL/SHM 文件：账号、设置、运行、日志、积分、通知等；
- `master.key`：首次启动生成（32 字节随机、0600 权限），用于 AES-256-GCM 加密账号密码、TOTP 密钥与通知配置；
- `profiles/<accountId>/`：每个账号独立的 Chromium profile（登录态与 Cookie）。

**备份**：先停止服务，把整个 `data/` 目录复制到安全位置；不要只复制 `rewards.db` 而漏掉 `master.key`。**恢复**：停止服务，把备份的 `data/` 放回数据目录（或把 `DATA_DIR` 指过去），确认运行用户可读写后启动。`master.key` 等同于解密钥匙，不要提交到 Git 或贴到聊天里。

## 配置项

`.env.example` 列出全部默认值。把 `.env` 放在仓库根目录即可；`.env` 已被 `.gitignore` 忽略。

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `4310` | HTTP 监听端口 |
| `HOST` | `127.0.0.1` | 默认只监听回环。Docker 中使用 `0.0.0.0`；不要未经反代/防火墙直接暴露公网 |
| `COOKIE_SECURE` | `false` | 通过 HTTPS 提供服务时设为 `true` |
| `DATA_DIR` | `./data` | 数据目录；相对路径按仓库根目录解析 |
| `LIVE_HEADLESS` | `true` | 任务运行时的 Chromium 是否无头；手动登录窗口始终有头 |
| `LIVE_AUTO_LOGIN` | `true` | 保存密码的账号连接时是否自动尝试填写并提交 Microsoft 登录表单；验证码/二次验证仍需手动。设为 `false` 可关闭 |
| `LIVE_DESKTOP_URL` | 空 | noVNC 远程桌面地址；设置后点「连接 / 重新登录」会自动打开它（已打开则复用），界面也显示「打开远程登录桌面」链接；本机运行留空，Docker Compose 自动设置 |

Docker 另有 `REWARDS_HOST_IP`、`REWARDS_HOST_PORT`、`REWARDS_IMAGE_TAG`、`REWARDS_NOVNC_HOST_IP`、`REWARDS_NOVNC_PORT`、`LIVE_CHROMIUM_ARGS`、`LIVE_DESKTOP_SCREEN`、`LIVE_DESKTOP_ENABLED`，详见 [`.env.example`](.env.example) 与 [Docker 指南](docs/DOCKER.md)。

## Docker 部署

**完整部署、运维与故障排查说明见 [`docs/DOCKER.md`](docs/DOCKER.md)。** 最小流程：

```bash
docker compose up -d --build
docker compose ps                 # 等到 Up ... (healthy)
docker compose logs -f rewards-console
```

- 控制台：**http://127.0.0.1:4310**；noVNC 远程登录桌面：**http://127.0.0.1:6080/vnc.html?autoconnect=true&resize=scale**。
- 数据在命名卷 `rewards-console_rewards-data`（容器内 `/data`）；`docker compose down` 保留数据，`down -v` 删除全部数据。
- 升级：先备份，更新代码后 `docker compose up -d --build`；命名卷保留。
- 镜像内置 Playwright Chromium（有头 + Headless Shell）、Xvfb、x11vnc、openbox、noVNC/websockify 与中文字体；入口脚本先启动虚拟桌面，再启动应用。
- **noVNC 没有内置密码**，默认只绑定宿主 `127.0.0.1:6080`。远程服务器请用 SSH 隧道或受保护的代理访问；不要把 6080 直接暴露到公网。noVNC 可以操作已登录的浏览器会话，请像保护账号密码一样保护它。
- 公网访问控制台请放在 HTTPS 反向代理后，保留原始 `Host`、关闭 SSE 缓冲并设置 `COOKIE_SECURE=true`。

![Docker 部署中的 noVNC 远程登录桌面](docs/screenshots/docker-live-desktop.png)

## 测试与验证

```bash
pnpm typecheck      # contracts、server、web 的 TypeScript 严格检查
pnpm test           # 服务端 Vitest 集成测试（临时数据目录，不访问外网）
pnpm i18n:check     # 静态检查中英词典覆盖率、占位符与复数形式（不启动浏览器）
pnpm build          # tsc --noEmit + Vite 生产构建
pnpm e2e            # 生产构建上的 Playwright 端到端；需要先 pnpm build
```

`pnpm test` 使用测试用 `FakeLiveRuntime` 注入运行器，不启动 Chromium、不访问 Microsoft；通知测试使用本地 HTTP capture server 与 mock fetch / nodemailer。`pnpm i18n:check` 通过 TypeScript AST 检查 `apps/web/src/i18n/en-*.ts` 与所有字面量 `t()` 调用：报告缺失词条、占位符/单复数不一致，以及英文译文里残留的中文（`Server酱` 品牌名除外）；当前 **665 个字面量调用 / 719 条生效英文词条，0 缺失、0 占位符错误**。

`pnpm e2e` 自包含：在空闲回环端口启动 `scripts/e2e-server.mts`（使用测试运行器，代替真实 Chromium），使用全新临时 `DATA_DIR`，结束后清理。流程覆盖：

- 首次 setup → live-only 空状态（确认无演示模式/演示数据入口、`/api/demo/seed` 为 404）
- **英文空状态**：用户菜单切到 English → 刷新后语言保持、`<html lang>`/`localStorage`/`/api/settings` 同步 → 概览、账号、任务、计划、运行、积分、通知、设置 8 个页面英文标题/空态、无中文残留（语言下拉的原生名称 `简体中文` 与品牌 `Server酱` 除外）→ 用户菜单切回中文
- 通过界面添加账号 → 连接时自动打开远程桌面标签页（重新登录复用同一标签页）→ 立即运行 → SSE → 5 个步骤成功（+103）→ 重试全部跳过
- 第二账号与多账号概览、主要页面、任务抽屉、移动端 390px 无横向溢出
- 通知渠道下拉 14 种、Server酱字段切换、Webhook 创建/发送测试、Server酱渠道配置
- 计划：随机错峰 30 分钟预览（两个账号时间不同）→ 卡片展示各账号下次时间 → 编辑对话框 → 立即触发 2 个账号 → 只收到 1 条合并的 `run.succeeded` 通知 → 删除
- **计划运行自动重新登录**：通过 E2E 专用测试运行器（仅 `scripts/e2e-server.mts` 注册的 `/api/__e2e/scheduled-relogin` 控制接口）清除小满今日单条「会话体检」完成记录并模拟一次登录失效 → 计划立即触发 2 个账号 → 小满运行检测到登录失效 → 自动重新登录并重试会话体检成功 → 今日已完成的搜索任务仍跳过 → 账号保持已连接、日志包含检测/重登/重试记录、2 个账号仍只发 1 条合并通知 → 截图 `14-auto-relogin-run.png`
- 多账号立即运行：界面提交 `/api/runs/batch` → 2 个账号全部结束后只收到 1 条合并通知
- 设置保存/恢复（无模式切换入口）→ 修改密码 → 退出 → 旧密码失败 → 新密码登录
- **英文登录与英文已登录状态**：退出后登录页切到 English（无中文残留）→ 旧密码显示英文错误（`Sign-in failed` / `Incorrect username or password`）→ 新密码登录并把语言同步为 `en-US` → 设置页英文（语言下拉为 English）→ 任务目录 / 计划空态 / 新建计划对话框 / 通知页 / 积分页全英文无中文残留 → `POST /api/runs` 生成英文跳过摘要、英文步骤日志、英文结束日志 → Webhook 收到英文单账号通知 → 英文运行详情/运行列表 → 用户菜单切回中文、历史英文记录不被改写
- 结束检查：console error 0、5xx 0（仅一条预期旧密码 401）

可选环境变量：`E2E_HEADED=1`、`E2E_SCREENSHOT_DIR=...`、`E2E_VERBOSE=1`、`E2E_BROWSER_PATH=...`。

**当前验证状态（2026-12-25）：**

- `pnpm typecheck` 通过；`pnpm test`：**11 个测试文件 / 60 项通过**。新增 `tests/scheduled-relogin.test.ts` 7 项：运行中掉登录→自动重登并重试当前任务成功；自动重登失败（验证码/二次验证，英文环境）→ `needs_human` 且不重复尝试；重登成功但重试同任务再次掉登录→本次不再二次尝试；计划预检查对待人工账号先重登再执行；预检查重登失败→全部步骤跳过；未保存密码/未连接/自动登录关闭不纳入计划；手动运行与重试不触发自动重登。`live-runtime.test.ts` 新增 3 项（验证码/二次验证/通行密钥页面识别、账号/密码错误识别、保存密码与 `LIVE_AUTO_LOGIN=false` 准入）。原有 i18n/通知/运行/调度 50 项全部通过。
- `pnpm i18n:check` 通过：665 个字面量 `t()` 调用 / 719 条生效英文词条，缺失 0、占位符/单复数不一致 0、英文含中文待复核 0。
- `pnpm build` 通过；`pnpm e2e` 通过（约 36–38 秒，账号=2、运行=8，含自动打开/复用远程桌面、随机错峰计划预览与编辑、**计划运行中自动重新登录并重试当前任务**、计划/手动多账号合并通知、英文空状态 8 页巡检、登录页英文错误、英文登录/页面/运行/通知、切回中文，console error 0、5xx 0）。
- Docker 镜像已按当前版本重建并重启（默认容器），`healthy`；命名卷保留 2 个真实账号（均 `connected`，积分 25076 / 182）与 6 条历史运行，数据库保持 schema v2（无 schema 变更）；控制台与 noVNC 均返回 200；默认语言为简体中文。旧版（2026-12-23）Docker 自动从 schema v1 迁移到 v2 前已备份并先在副本验证。
- **真实 GitHub 联合登录页验证（2026-12-23）**：在独立容器 profile 中使用 `1931920948@qq.com` 走到「在 GitHub 上登录」页，实际调用新版 `advanceLoginToPasswordEntry` 后自动点击「其他登录方法」→「使用密码」，成功到达「输入你的密码」页（密码框可见）；没有在该探测中提交真实密码。`gmail` 账号仍走标准密码页。
- 真实账号历史验证（2026-12-22）：两个账号通过 noVNC 自动填写登录成功；每日活动 3/3、必应搜索 1/1、活动进度读取与日常任务 15/40→40/40（搜索、测验、拼图）均在真实面板上确认；移动应用签到/Edge 激活无法通过网页完成。
- **自动重新登录验证边界**：调度/预检查/运行中重试/失败回退/开关与准入逻辑由 `FakeLiveRuntime` 集成测试 + E2E 验证；验证码/二次验证/通行密钥与账号密码错误页面识别、自动登录关闭/未保存密码准入有单测。`PlaywrightLiveRuntime.relogin` 复用已验证的 `attemptAutoLogin` / `advanceLoginToPasswordEntry` 表单填写流程，但**未用真实账号密码完成一次真实掉登录后的完整自动重登**（避免重复提交真实凭据/触发风控）；它不自动生成 TOTP、不绕过验证码或通行密钥，这类情况会转人工并在通知中说明。
- **国际化验证范围**：英文界面/服务端内容用 `FakeLiveRuntime` 端到端 + 服务端英文模式集成测试验证（含真实浏览器中切换、登录页英文错误、英文运行与 Webhook 通知）；真实 Rewards 账号的英文生成未再跑（登录/积分与语言无关，服务端文案按当前设置语言生成）；仅提供简体中文与英文，其它语言（繁中、日文等）仅是可选的账号浏览器语言，不是控制台界面语言；服务端控制台日志（Docker logs）仍为中文，历史运行/通知保留生成时语言。
- **未验证**：Server酱、PushPlus、企业微信、钉钉、飞书、Bark、ntfy、Gotify、PushDeer、Telegram、Discord、Slack、SMTP 等外部渠道的真实投递（自动化测试只验证了请求构造与本地 Webhook）；GitHub 联合登录页之后的真实密码提交与登录态变化；随机错峰在真实 Rewards 账号上的多日定时触发（调度逻辑以可控基准时间 + 短窗口自动化验证）；自动打开远程桌面在 Edge/Chromium 测试中通过，Safari/Firefox 的弹窗策略未实测；HTTPS 反向代理；`linux/amd64` 等其它架构构建。

## HTTP API 速览

所有接口返回 JSON（SSE 除外），错误统一为 `{ "error": { "code", "message" } }`。除 `/api/health` 与 `/api/auth/{status,setup,login}` 外都需要有效会话 Cookie；写请求若带 `Origin`，必须与当前 Host 同源。完整字段见 [`docs/SPEC.md`](docs/SPEC.md) 与 `packages/contracts/src/index.ts`。

| 分组 | 主要接口 |
| --- | --- |
| 公共 / 认证 | `GET /api/health` · `GET /api/auth/status` · `POST /api/auth/setup` · `POST /api/auth/login` · `POST /api/auth/logout` · `POST /api/auth/password` |
| 账号 | `GET/POST /api/accounts` · `GET/PATCH/DELETE /api/accounts/:id` · `POST /api/accounts/:id/connect` · `POST /api/accounts/:id/disconnect` |
| 任务配置 | `GET /api/tasks` · `PUT /api/accounts/:accountId/tasks/:taskId` |
| 运行 | `GET/POST /api/runs` · `POST /api/runs/batch`（多账号共享批次） · `GET /api/runs/:id` · `GET /api/runs/:id/stream`（SSE） · `POST /api/runs/:id/cancel` · `POST /api/runs/:id/retry` |
| 计划 | `GET/POST /api/schedules` · `PATCH/DELETE /api/schedules/:id` · `POST /api/schedules/:id/trigger` |
| 概览 / 积分 | `GET /api/overview` · `GET /api/points?days=7|30|90` |
| 通知 | `GET/POST /api/notifications` · `PATCH/DELETE /api/notifications/:id` · `POST /api/notifications/:id/test` |
| 设置 | `GET/PATCH /api/settings` |

补充：`GET /api/accounts/:id` 返回 `{account, tasks, recentRuns}`；`POST /api/accounts/:id/connect` 返回 `{account, message}`；`GET /api/runs/:id/stream` 发送包含 `run / steps / logs / generatedAt` 的完整快照，终态发送 `done` 并关闭。`ScheduleDto` 新增 `randomWindowMinutes`、`accountNextRuns: {accountId, runAt}[]`；`RunDto` 新增 `batchId`（单账号运行/重试为 `null`）；`POST /api/runs/batch` 返回 `{batchId, runs, failures}`。`SettingsDto` 新增 `language: 'zh-CN' | 'en-US'`，`PATCH /api/settings` 可传 `{ language }`；任务目录、运行摘要/日志、会话提示、通知正文以及 API 错误信息按当前语言生成；错误 `code`、Webhook `event` 等机器字段不随语言变化。

## 安全设计

- 首次启动生成 `data/master.key`（32 字节随机、0600 权限）；账号密码、TOTP 密钥与通知配置用 AES-256-GCM 加密保存；API 永不返回明文，只返回 `hasPassword` / `hasTotp` / `configuredFields`。
- 管理员密码使用 scrypt 哈希；会话令牌只在 Cookie 中出现，数据库存 SHA-256。Cookie 为 HttpOnly、SameSite=Lax、Path=/、7 天；HTTPS 请设置 `COOKIE_SECURE=true`。
- 修改密码后其它会话失效并为当前浏览器换发新会话；登录失败 5 次冷却 60 秒（有测试覆盖）；首次 setup 只能成功一次。
- 所有写接口用 Zod 校验输入；通知 Webhook 仅允许 HTTP(S)；账号邮箱、时区、cron 等在服务端验证。
- 这是单管理员、自托管优先的项目：没有多用户/RBAC、2FA 登录、审计日志或“忘记密码”通道。请只在你信任的机器上运行，默认保持监听 `127.0.0.1`；对公网使用时请放在可信 HTTPS 反向代理与访问控制之后。
- 不包含验证码绕过、指纹伪装、代理轮换或规避风控。能否登录、是否被要求验证由 Microsoft 决定。

## 项目结构

```text
rewards-console/
├─ apps/
│  ├─ server/                    # Fastify API、SSE、SQLite、调度、通知与 Playwright 运行器
│  │  ├─ src/
│  │  │  ├─ routes/              # 认证、账号、任务、运行、计划、通知、系统
│  │  │  ├─ services/            # 业务服务（runs、scheduler、notifications、settings…）
│  │  │  ├─ tasks/               # 任务目录、live-runtime（Playwright 与 Rewards DOM 适配）
│  │  │  ├─ i18n.ts              # 服务端双语：全局语言、内联 serverT、共享校验文案映射
│  │  │  └─ db/                  # SQLite schema 与迁移
│  │  └─ tests/                  # Vitest 集成测试、i18n 英文用例与 FakeLiveRuntime 测试运行器
│  └─ web/                       # React + Vite + TanStack Query 前端
│     └─ src/i18n/               # I18nProvider / useI18n / useLanguageSwitcher + en-*.ts 词典
├─ packages/contracts/           # 共享类型、Zod 输入 schema
├─ scripts/
│  ├─ e2e.mjs                    # live-only 端到端（测试运行器）
│  ├─ e2e-server.mts             # E2E 专用服务入口
│  └─ check-i18n.mjs             # 静态词条/占位符/单复数检查（pnpm i18n:check）
├─ docker/entrypoint.sh          # Xvfb + noVNC + 应用启动
├─ docs/                         # DOCKER.md、SPEC.md、PLAN.md、ROADMAP.md、screenshots/
├─ Dockerfile · compose.yaml · .env.example
└─ README.md · LICENSE
```

## 已知限制

- **实验性站点适配**：Rewards 页面/接口随时可能改版；选择器变化、地区差异、账号资格差异会导致失败或部分完成，任务会如实报告，不会伪装成功。
- 移动应用签到（Bing 手机 App 专属）、Edge 激活需要手动；TOTP 不会自动生成验证码；不保存失败截图。
- 浏览器可能拦截自动打开的远程桌面弹窗；此时 Toast 会提示，请使用账号页/详情/设置页中的「打开远程登录桌面」链接（同一浏览器标签页可复用）。
- 自动登录对「在 GitHub 上登录」页的处理依赖 Microsoft 当前页面文案（其他登录方法 / 使用密码）；若微软改版、出现通行密钥/验证码/二次验证或密码失效，会停在登录窗口等待手动完成，程序不会绕过验证。
- 搜索结果/积分到账存在延迟；搜索任务未确认时会返回 `partial`，稍后重跑可确认，不会重复刷搜索。
- 登录窗口最长保留 10 分钟；服务重启会关闭未完成的登录窗口，但 profile 中的登录态会保留。
- 随机错峰窗口最多 180 分钟，按秒分配并由 500ms 轮询触发（实际入队可能比计划晚不到 1 秒）；窗口内账号未连接、被停用、正在运行或没有启用任务时会被跳过。多个计划若撞到同一账号，仍受账号互斥保护，后到的会跳过。
- 合并通知必须等同一批次所有账号结束（含随机窗口最晚的账号）才发送；如果某个账号长时间运行，通知会相应延后。批次没有重试队列，投递失败只记日志。
- **自动重新登录限制**：仅计划触发（cron 自动与计划「立即触发」）启用，手动「立即运行」与重试保持原行为；要求账号保存了密码且 `LIVE_AUTO_LOGIN` 未设为 `false`；`unlinked` 账号不会自动连接。每次计划运行最多自动重登 1 次，最多重试当前任务 1 次（从该任务开头重跑，不跳过已经做过的子步骤）；验证码、二次验证/TOTP、通行密钥、账号/密码错误、登录窗口占用或约 45 秒内未读到已登录面板都会转为 `needs_human` 等待人工。保存密码且自动登录开启的待人工账号会持续出现在下一次计划中并重试一次，若长期需要人工验证，请修正账号或关闭 `LIVE_AUTO_LOGIN`。
- 无多用户、无内置 TLS、无独立 worker；任务执行在 Node 进程内异步进行，重启会中断正在进行的运行并恢复排队中的运行。
- 通知依赖各第三方服务的协议与可用性；项目不内置重试队列，发送失败只记录日志。
- **国际化范围**：目前只提供简体中文与 English 两种界面/内容语言（账号的浏览器 locale 可另选繁中/日文，但控制台 UI 不会随之切换）；English 覆盖界面、任务目录、API 错误、运行日志/摘要、会话提示与通知，但历史运行与通知不会回译，切回中文后历史英文记录保持原样；服务端控制台日志（Docker logs）和少量内部错误仍为中文；技术标识、渠道品牌名（如 Server酱）与用户输入不翻译。

## 文档与许可

- [Docker 部署指南](docs/DOCKER.md)
- [产品与接口规格](docs/SPEC.md)
- [开发与验证计划](docs/PLAN.md)
- [升级路线图建议](docs/ROADMAP.md)
- 许可证：[MIT](LICENSE)
