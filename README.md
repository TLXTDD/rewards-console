# Rewards Console · 奖励控制台

一个自托管、全栈自研的 Microsoft Rewards 任务管理台：管理多个账号的会话与任务，按 cron 计划自动排队，实时查看每一步的日志与结果，并把积分走势、通知和需要注意的事项放在同一个地方。

界面全部为中文，产品名叫 **Rewards Console / 奖励控制台**。本项目没有使用参考仓库的代码、控制 API 或第三方 dashboard；前后端与管理台的视觉都是在本仓库内实现的。

![概览页（演示模式）](docs/screenshots/overview.png)

> ## 使用前请先阅读：合规与账号风险
>
> 自动执行 Microsoft Rewards 任务**可能违反 Microsoft Rewards 使用条款，并导致积分失效、账号受限或封禁**。是否使用、在哪些账号上使用、以及使用频率，完全由你自行判断并承担风险。
>
> 本项目**不提供也不应被用于**验证码识别或绕过、指纹伪装、代理轮换、规避风控等用途。登录失效、二次验证、人机校验都会让账号进入「需要人工处理」并停下，等待你本人在自己的浏览器中处理。请遵守你所在地区的法律与 Microsoft 的条款。
>
> **真实模式目前是实验性、部分实现。** 已在本机真实 Microsoft 账号上验证登录、每日活动、必应搜索打卡、活动进度与日常任务；移动应用签到是 Bing 手机 App 专属（网页「立即签入」只跳转 App 下载页），Edge 激活等仍需手动。只想先看看界面和流程的话，请留在默认的**演示模式**。

---

## 目录

- [截图](#截图)
- [能做什么](#能做什么)
- [快速开始](#快速开始)
- [第一次打开](#第一次打开)
- [演示模式与真实模式](#演示模式与真实模式)
- [任务目录与每日完成口径](#任务目录与每日完成口径)
- [调度与通知](#调度与通知)
- [数据、备份与恢复](#数据备份与恢复)
- [配置项](#配置项)
- [Docker 部署](#docker-部署)
- [测试与验证状态](#测试与验证状态)
- [HTTP API 速览](#http-api-速览)
- [安全设计](#安全设计)
- [项目结构](#项目结构)
- [已知限制](#已知限制)
- [文档与许可](#文档与许可)

## 截图

以下截图都使用**演示模式 + 演示数据**，账号邮箱是 `@example.com`，没有真实 Microsoft 账号。

| 概览 | 运行详情（实时日志与步骤时间线） |
| --- | --- |
| ![概览](docs/screenshots/overview.png) | ![运行详情](docs/screenshots/run-detail.png) |

| 账号详情 | 移动端（390px） |
| --- | --- |
| ![账号详情](docs/screenshots/account-detail.png) | ![移动端概览](docs/screenshots/mobile-overview.png) |

任务目录（五个内置任务、配置摘要与真实模式适配标记）：

<img src="docs/screenshots/tasks.png" alt="任务目录" width="780" />

> 截图里的「演示模式」横幅会一直显示在演示模式下，直到你在设置里切到真实模式。真实模式的界面会明确标出「实验性」与部分支持/需手动完成的任务。

## 能做什么

- **单管理员、自托管**：首次启动在浏览器创建唯一管理员，之后登录使用 HttpOnly 会话 Cookie。数据与密钥都留在自己的数据目录里。
- **账号管理**：多个 Rewards 账号；名称、邮箱、语言、账号时区、启停、备注、可选密码与 TOTP 密钥（加密保存；保存的密码会在真实模式连接时尝试自动填写）；会话状态 `待登录 / 已连接 / 需人工处理`；连接、断开、编辑、删除。
- **任务目录**：5 个内置任务，每个账号独立开关与配置；任务配置按字段动态渲染并做服务端校验。
- **运行**：立即运行（可选多个账号与指定任务）、按账号互斥排队、步骤时间线、SSE 实时日志、取消、重试。运行结束后保留可检索的步骤、日志与结果摘要。
- **计划**：cron 预设或自定义表达式、独立时区、账号多选、任务多选；支持启停、立即触发、编辑与删除。到点时只有已连接且启用的目标账号会被排队。
- **概览与积分**：今日完成进度、7 天成功率、待处理账号、下次计划、最近运行；总积分/账号积分走势、7/30/90 天切换、时间范围统计和快照表。趋势图与 sparkline 是自绘 SVG。
- **通知**：Webhook、Server酱、PushPlus、Telegram；支持按事件订阅、启用/停用、发送测试。配置加密保存，列表与页面永不回显密钥值。
- **演示模式**：不访问 Microsoft，把账号、计划、运行、日志、积分与通知都走一遍；可一键载入 3 个演示账号、30 天积分快照（90 条）、15 条历史运行和 2 个计划。
- **界面**：暖纸色背景、深松绿侧栏、青柠点缀的响应式设计；桌面侧栏和移动抽屉、表格在窄屏重排、模态框、toast、空状态、加载骨架、错误重试与键盘焦点样式。
- **生产形态**：单个 Node 服务同时提供 API、SSE 与构建后的前端静态文件；提供 Dockerfile 与 Compose，镜像内置 Chromium + Xvfb + noVNC，真实模式也能在 Docker 中手动登录与运行。

## 快速开始

### Docker 部署（推荐）

只需要 **Docker Engine 24+ 与 Docker Compose v2**，不需要在宿主机安装 Node 或 pnpm：

```bash
cd rewards-console
docker compose up -d --build
```

等 `docker compose ps` 显示 `healthy` 后打开 **http://127.0.0.1:4310**。数据保存在命名卷 `rewards-console_rewards-data` 中，重建容器不会丢失；`docker compose down` 停止并移除容器（保留数据），**`docker compose down -v` 会删除全部数据**。

端口、绑定地址、HTTPS Cookie、镜像标签、备份/恢复、升级、离线镜像与 Nginx/Caddy 反代配置，都写在独立的 **[Docker 部署指南](docs/DOCKER.md)**。要点：默认只监听宿主 `127.0.0.1:4310`；远程部署请走 HTTPS 反向代理并设置 `COOKIE_SECURE=true`；**镜像内置 Playwright Chromium 与 Xvfb/noVNC 远程登录桌面**——真实模式点「连接账号」后，打开 **http://127.0.0.1:6080/vnc.html?autoconnect=true&resize=scale** 即可查看 Chromium 登录窗口；保存了密码的账号会自动尝试填写并提交，验证码、二次验证或自动填写失败时请手动完成（远程主机请用 SSH 隧道或受保护的反向代理访问 6080，详见指南）。

### 本地 Node 运行

要求：**Node.js 24 或更新**，以及 **pnpm**（仓库的 `packageManager` 是 `pnpm@12.30.1`）。

```bash
cd rewards-console
pnpm install
pnpm build
pnpm start
```

然后打开 **http://127.0.0.1:4310**。

- 没有全局 pnpm 的话，可以用 `corepack enable`，或 `npm install -g pnpm@12.30.1`。
- 第一次 `pnpm install` 会安装 `better-sqlite3`。如果当前平台没有可用的预编译二进制、需要源码编译，Linux 上通常需要 `python3`、`make` 和 C++ 编译器（例如 `build-essential`）。本项目在 macOS + Node 24 上完成了验证。
- `pnpm start` 直接启动生产服务端并托管 `apps/web/dist`。修改前端后要重新 `pnpm build`。
- 默认数据目录是仓库下的 `data/`（`.gitignore` 已忽略）。需要改端口、主机或数据目录时，把 `.env.example` 复制为 `.env` 再改；环境变量见[配置项](#配置项)。
- 停止服务用 `Ctrl+C`；服务端会停止调度器、取消活动运行并关闭数据库。

开发模式（可选）：

```bash
pnpm dev
# API 服务：  http://127.0.0.1:4310
# 前端界面：  http://127.0.0.1:5173  （Vite 开发服务器，/api 由它代理到 4310）
```

`pnpm dev` 会同时启动服务端 `tsx watch` 与 Vite。开发模式下的数据目录仍然是 `./data`。

## 第一次打开

1. 第一次访问会转到 `/setup`，填写管理员用户名与密码（至少 8 位）并创建管理员。之后访问 `/login` 登录。
2. 默认是**演示模式**。概览页空状态会引导你：
   - 点「载入演示数据」：立即拥有 3 个示例账号（陈一、林溪、小满）、历史运行、30 天积分、2 个启用计划；或
   - 点「添加第一个账号」：创建自己的账号，再点「连接」。
3. 在演示模式下，账号的「连接」会立刻把会话设为已连接，并注明「不会访问 Microsoft」。之后可以点「立即运行」，看步骤时间线、SSE 日志和积分变化。
4. 设置页可以切换运行模式、修改默认时区与并发、修改管理员密码。**切换运行模式会把所有账号的会话重置为待登录**，需要重新连接。

演示数据只在「演示模式 + 当前没有任何账号」时可用；不会覆盖已有数据。演示运行也是模拟的：任务、步骤与积分都不访问 Microsoft，不保证与真实 Rewards 行为一致。

## 演示模式与真实模式

| | 演示模式（默认） | 真实模式（实验性） |
| --- | --- | --- |
| 用途 | 体验界面、调度、任务流程、通知与积分 | 在本机用 Playwright 访问真实 Rewards |
| Microsoft 访问 | 不访问 | 会访问 `rewards.bing.com` / `bing.com` |
| 连接方式 | 点「连接」即成功 | 点「连接账号」在 Chromium 中打开登录页，由你手动登录；本机运行时窗口直接弹出，Docker 部署时显示在 noVNC 远程桌面中。轮询确认登录态后变成已连接 |
| 任务适配 | 5 个任务全部本地模拟，默认一轮 +103 分 | 已按 2026-12 新版 Rewards 适配：每日活动、必应搜索打卡、活动与连续打卡、日常任务；移动应用签到/Edge 激活需手动 |
| 积分 | 演示积分，模拟规则 | 仅依赖真实 Rewards 面板读数，且以任务实际结果为准 |
| 适合谁 | 先用演示数据评估、开发与测试 | 了解并接受账号风险、在本机桌面环境使用的人 |

**真实模式的 v1 边界（请务必读）：**

- `session.check`（会话体检）：读取 Rewards 面板的可用积分，确认登录态仍有效。
- `rewards.daily`（每日活动）：打开 Rewards 面板的「每日活动」，点击未完成的 +10 活动卡片（搜索、测验等卡片类型均可），完成后核对「每日活动 活动: n/3」进度。
- `rewards.search`（必应搜索打卡）：新版 Rewards 每天完成 **1 次**必应搜索即可完成「搜索 1/1」打卡。默认只执行 1 次，通过面板的「立即搜索」入口进入必应完成搜索；若面板已显示 1/1 会自动跳过，不再做 30 次无用搜索。搜索打卡进度可能延迟更新，首次运行若仍显示 0/1 会如实返回 `partial`，稍后重跑本任务即可确认（不会重复搜索）。旧版 30 桌面 + 20 移动的默认配置会自动迁移为 1 次。
- `rewards.activities`（活动与连续打卡）：读取「活动」和「连续打卡任务」进度，补做网页可完成的必应搜索（1/1）与每日活动（3/3）；移动应用签到（0/1）和 Edge 激活需要在对应应用中手动完成，结果会明确列出，不会假装完成。移动应用签到是 Bing 手机 App 专属：面板上的「立即签入」链接指向 `bingapp.microsoft.com` 的 App 下载页，网页端没有签到入口，所以当前基于桌面 Chromium 的方案无法自动完成。
- `rewards.dailyTasks`（日常任务）：打开「积分赚取」页的「日常任务」区域，完成未完成的 +10/+15/+5 卡片并核对「日常任务 n/40」进度；支持普通搜索链接、必应首页小测验（自动依次作答并查看结果）和拼图页（打开后等待计入）。已完成卡片自动跳过；若账号当天没有日常任务（0/0）会正常跳过。
- 真实模式已在本机真实 Microsoft 账号上验证：两个账号通过 noVNC 登录/自动填写登录成功；每日活动卡片全部完成并即时到账；必应搜索经「立即搜索」后进度由 0/1 变为 1/1；活动与连续打卡可正确读取进度并跳过已完成项；账号 A 的日常任务由 15/40 做到 40/40（搜索 +15、测验 +5、拼图 +5），账号 B 当日无日常任务（0/0）正确跳过。移动应用签到、Edge 激活不可通过网页自动完成。
- 如果账号保存了登录密码，点「连接账号」后程序会在 Chromium 中**自动尝试填写邮箱和密码并提交** Microsoft 登录表单（可用 `LIVE_AUTO_LOGIN=false` 关闭，默认开启）；遇到验证码、二次验证、保持登录提示或自动填写失败时，仍需要你在 Chromium 窗口里手动完成。TOTP 密钥目前只加密保存，不会自动生成验证码。程序不会绕过验证码、指纹或风控。
- 登录状态与可用积分从 Rewards 面板页面（`可用积分 / Available points`）读取；2026-12 起新版面板为 Next.js 服务端渲染，旧的 `/api/getuserinfo` 接口已不可用，旧版读取方式会一直显示「待登录」，现已在 `live-runtime.ts` 中修正。
- 真实模式已在本机真实 Microsoft 账号上验证登录、每日活动、必应搜索打卡与活动进度读取；网站改版或选择器变化时仍会如实失败。v1 **不保存失败截图**，排查只能依靠步骤消息、detail 与日志。
- 每一项任务在任务目录与账号设置里都有「真实模式适配」标记；部分支持或需手动完成的任务会显示明确说明。

**真实模式的前置条件与登录步骤：**

1. 本机 Node 运行时，在首次使用前给 Playwright 安装 Chromium（只需要做一次；Docker 镜像已内置，无需执行）：

   ```bash
   pnpm --filter @rewards-console/server exec playwright install chromium
   ```

   在 Linux 上可能还需要系统依赖；如果启动失败，任务日志/错误里会给出错误与安装提示。

2. 准备一个能显示有头登录窗口的位置：
   - **本机 Node 运行**：在带图形桌面的机器上启动，登录窗口会直接弹出；
   - **Docker 部署**：镜像内置 Xvfb 虚拟显示与 noVNC，默认映射到 **http://127.0.0.1:6080/vnc.html?autoconnect=true&resize=scale**；远程服务器请用 SSH 隧道（`ssh -L 6080:127.0.0.1:6080 用户@服务器`）或带访问控制的代理打开它。详见 [Docker 部署指南](docs/DOCKER.md)。
3. 设置 → 运行模式 → 「切换到真实模式」→ 确认会话重置。
4. 账号详情 → 「连接账号」→ 在本机弹出的浏览器或远程登录桌面（noVNC）里的 Chromium 窗口中完成登录。保存了密码的账号会自动尝试填写并提交，验证码/二次验证等需要你手动完成。登录成功后服务端会从 Rewards 面板读到积分并把状态更新为「已连接」（最长等待约 10 分钟）；如果没成功，可重新连接或手动在窗口中登录。
5. 在账号详情点「立即运行」，或设置计划。搜索任务默认 1 次即可，请保持克制并遵守条款。

**模式切换与重置：** 不论从演示切到真实，还是从真实切回演示，所有账号的会话状态都会被重置为「待登录」并保留提示文字，账号、任务配置、历史记录仍会保留。这是刻意设计，避免把演示会话或旧浏览器 profile 当成真实会话。

## 任务目录与每日完成口径

| 任务 | 配置（每账号独立） | 演示积分 | 真实模式 v1 |
| --- | --- | --- | --- |
| `session.check` 会话体检 | 无 | 0 | 已写适配路径（登录态检查） |
| `rewards.daily` 每日活动 | 无 | +30（3 个 +10 活动卡片） | 已适配：点击未完成的每日活动卡片，核对完成进度 |
| `rewards.search` 必应搜索打卡 | `desktopCount` 0–50，默认 **1** | 每次 3 分；默认 **3** | 已适配：经「立即搜索」执行 1 次必应搜索，核对「搜索 1/1」；已完成则跳过 |
| `rewards.activities` 活动与连续打卡 | 无 | +30（演示） | 部分适配：补做必应搜索与每日活动并核对连续打卡；移动应用签到、Edge 激活需手动 |
| `rewards.dailyTasks` 日常任务 | 无 | +40（演示） | 部分适配：点击并完成「日常任务」区域的搜索、测验、拼图卡片，核对 n/40 进度；0/0 时跳过 |

- 演示默认一轮：30 + 3 + 30 + 40 = **103 分**；搜索次数设 0 时搜索会跳过且成功不加分。
- 每个账号用**自己的时区**计算「今天」。某账号某任务当天已经 `success` 时，再次运行会把该步骤标记为 `skipped`（已完成，不重复执行也不重复加积分）；失败或部分完成不会写入每日完成。
- 同一账号同一时刻只允许一条 `queued` 或 `running` 的运行；带 `taskIds` 的立即运行可以显式指定任务，即使该账号平时没有启用它。
- 运行前会检查账号启用与连接状态；未连接会让运行进入 `needs_human`，并把后续步骤跳过、把账号标成需要人工处理。
- 每轮非取消的已结束运行会为该账号记录一条积分快照。趋势页按设置时区聚合、无快照的日期沿用最近读数；没有真实同步的 Rewards 后台，也没有保证到账的机制。
- 演示模式的搜索按配置次数模拟；真实模式默认只执行 1 次必应搜索，并在「搜索 1/1」已完成时跳过。它不是在后台刷量，也不应被改造成那样。

## 调度与通知

**调度**

- 每条计划独立使用 cron 表达式与 IANA 时区；支持每天/工作日等预设，也可以直接输入 5 段或带秒的 6 段 cron。下一次执行由服务端用 croner 计算。
- 目标账号留空 = 所有**启用且已连接**的账号；任务留空 = 各账号自己启用的任务。被选中的账号如果未连接、停用、忙碌或没有可执行任务，会被跳过而不是强行运行。
- 「立即触发」和定时触发走同一条入队路径，返回 `{queued, skipped}`；不会改变下一次执行时间。计划列表上已经停用的计划也仍可手动立即触发。
- 计划页显示人类可读的周期、原始 cron、时区、目标、下次执行与最近触发时间。时区不会自动跟随设置页的默认时区改变。

**通知**

- 渠道：`webhook`（HTTP(S) JSON POST，字段 `url`）、`serverchan`（`sendKey`）、`pushplus`（`token`）、`telegram`（`botToken`、`chatId`）。
- 事件：`run.succeeded`、`run.partial`、`run.failed`、`run.needs_human`。新建渠道默认订阅部分完成/失败/需要人工处理，可以自行调整。
- 发送在运行结束后异步进行，超时 8 秒，失败不会改变运行状态；v1 不保留投递历史或重试队列。
- 配置整体加密保存。列表 API 只返回 `configuredFields`（已配置的字段名），页面不会回显密钥或 URL 值；编辑时留空表示保持原值。更换渠道类型时需重新填写新类型的全部字段。
- 演示模式下运行事件也会按已启用渠道真实发送（任务本身仍是模拟）；测试按钮会立即发送一条测试消息。请只在测试时使用本地模拟地址，不要把真实测试端点或密钥提交到仓库里。
- 页面显示每个渠道的启用状态、事件与已配置字段数；支持发送测试、编辑与删除，所有错误都会在界面中反馈。

## 数据、备份与恢复

运行时数据都在数据目录（默认 `rewards-console/data/`）：

- `rewards.db` 及 SQLite WAL/SHM 文件：账号、设置、运行、日志、积分、通知等；
- `master.key`：首次启动时生成的主密钥（32 字节随机、0600 权限），用于 AES-256-GCM 加密账号密码、TOTP 密钥与通知配置；
- `profiles/<accountId>/`：只有真实模式登录后才出现，每个账号独立的 Chromium profile。

**备份**：先停止服务（让 SQLite WAL 干净落盘），把整个 `data/` 目录复制到安全位置。不要只复制 `rewards.db` 而漏掉 `master.key`；没有密钥就无法解密已保存的凭证与通知配置。`master.key` 等同于解密钥匙，不要提交到 Git、贴到聊天里或放在公开网盘。

**恢复**：停止服务，把备份的 `data/` 放回数据目录位置（或把 `DATA_DIR` 指过去），确认运行用户可读写，再启动。若换了机器/平台，保留原 `data/` 与同一份 `master.key` 即可。恢复前可以另外保留一份旧目录以备回退。

## 配置项

`.env.example` 里列出了全部默认值。把 `.env` 放在仓库根目录即可；真实的 `.env` 已被 `.gitignore` 忽略。

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `4310` | HTTP 监听端口 |
| `HOST` | `127.0.0.1` | 默认只监听回环地址。Docker 里使用 `0.0.0.0`；不要未经反代/防火墙直接暴露到公网 |
| `COOKIE_SECURE` | `false` | 通过 HTTPS 提供服务时设为 `true`，让会话 Cookie 带 `Secure` |
| `DATA_DIR` | `./data` | 数据目录；相对路径按仓库根目录解析，也可以写绝对路径 |
| `DEMO_DELAY_MS` | `220` | 演示执行器每个阶段的模拟延迟（毫秒），用于观察 UI 与 SSE |
| `LIVE_HEADLESS` | `true` | 真实模式任务运行时的浏览器是否无头；手动登录窗口始终有头 |
| `LIVE_AUTO_LOGIN` | `true` | 保存了密码的账号在连接时是否自动尝试填写并提交 Microsoft 登录表单；验证码/二次验证仍需手动完成。设为 `false` 可关闭 |
| `LIVE_DESKTOP_URL` | 空 | 远程桌面（noVNC）地址。设置后界面会显示「打开远程登录桌面」并引导到该地址手动登录；本机运行留空，Docker Compose 自动设置 |

本机运行真实模式时还需要 Playwright 的 Chromium 与图形桌面（见上文）；Docker 镜像已内置 Chromium、Xvfb 与 noVNC，无需在 `.env` 里配置浏览器路径。容器内的 Chromium 启动参数由 Compose 的 `LIVE_CHROMIUM_ARGS` 提供（默认 `--no-sandbox --disable-dev-shm-usage --disable-gpu`，因为浏览器运行在已有隔离的容器内且无 GPU）。

## Docker 部署

**完整的部署、运维与故障排查说明请见 [`docs/DOCKER.md`](docs/DOCKER.md)。** 最小启动流程：

```bash
cd rewards-console
docker compose up -d --build
docker compose ps                 # 等到 Up ... (healthy)
docker compose logs -f rewards-console
```

- 打开 **http://127.0.0.1:4310**。默认只映射到宿主回环 `127.0.0.1`，不会直接对外监听；首次访问引导创建管理员。
- 数据保存在命名卷 `rewards-console_rewards-data`（容器内 `/data`），包含 SQLite 数据库与 `master.key`。`docker compose down` 移除容器但保留数据；**`docker compose down -v` 会删除命名卷与全部数据**，只在确实要清空时使用。
- 通过 `.env` 可调整 `REWARDS_HOST_IP`、`REWARDS_HOST_PORT`、`REWARDS_IMAGE_TAG`、`REWARDS_NOVNC_HOST_IP`、`REWARDS_NOVNC_PORT`、`LIVE_DESKTOP_URL`、`COOKIE_SECURE`、`DEMO_DELAY_MS`，详见 [`.env.example`](.env.example) 与 Docker 指南。
- 备份/恢复使用已停止的服务卷 + 应用镜像自带的 `tar` 流式完成，命令与验证结果见 [Docker 指南的备份章节](docs/DOCKER.md#备份已验证)；请不要只复制 `rewards.db` 而漏掉 `master.key`。
- 公网/远程访问请放在 HTTPS 反向代理后，保留原始 `Host`、关闭 SSE 缓冲，并设置 `COOKIE_SECURE=true`；Nginx 与 Caddy 示例见 Docker 指南。不要在未加防护的情况下把 4310 暴露到公网。
- 升级：先备份，更新代码后再次 `docker compose up -d --build`；命名卷保留，数据不丢。
- **真实模式现在可在 Docker 中使用**：镜像内置 Playwright Chromium 与 Xvfb/noVNC，Compose 默认把远程登录桌面映射到宿主 `127.0.0.1:6080`。在真实模式下点「连接账号」，再打开 **http://127.0.0.1:6080/vnc.html?autoconnect=true&resize=scale**（或账号页/设置页里的「打开远程登录桌面」），在 Chromium 窗口中手动登录即可。真实模式的站点适配仍是实验性的（见上文）；远程服务器请用 SSH 隧道或受保护的代理访问 noVNC，不要直接暴露 6080。

> Dockerfile 使用 Node 24 多阶段构建：构建阶段安装 `python3`/`make`/`g++`（用于 `better-sqlite3` 可能的源码编译）并执行 `pnpm build`；运行阶段以非 root 的 `node` 用户运行，安装 Playwright Chromium（含无头 shell）、Xvfb、x11vnc、openbox、noVNC/websockify 与中文字体，再通过入口脚本启动虚拟桌面与应用。容器内 `HOST=0.0.0.0`、`PORT=4310`、`DISPLAY=:99`、`DATA_DIR=/data`，映射 `4310` 与 `6080`，带 `/api/health` 健康检查。镜像按宿主架构构建。`docker compose` 默认带 `init: true`、512MB `shm_size`、日志轮转与 `unless-stopped` 重启策略。

![Docker 部署中的 noVNC 远程登录桌面：Chromium 已打开 Microsoft Rewards 页面](docs/screenshots/docker-live-desktop.png)

> 上图为 Docker 部署时通过 `127.0.0.1:6080` 看到的远程登录桌面：点击「连接账号」后 Chromium 在容器的虚拟显示中打开 Rewards 页面，由你手动点「登录」并在弹出的 Microsoft 登录页完成验证。noVNC 没有内置密码，请保持其只绑定回环地址，并通过 SSH 隧道访问远程服务器。

## 测试与验证状态

在仓库根目录：

```bash
pnpm typecheck      # contracts、server、web 的 TypeScript 严格检查
pnpm test           # 服务端 Vitest 集成测试（临时数据目录，不访问外网）
pnpm build          # tsc --noEmit + Vite 生产构建
pnpm e2e            # 生产构建上的 Playwright 全流程；需要先 pnpm build
```

`pnpm e2e` 是自包含的：它会在一个空闲回环端口启动自己的服务端，使用全新的临时 `DATA_DIR` 与很小的 `DEMO_DELAY_MS`，结束后清理数据。它只走演示模式，通知测试使用脚本内启动的本地 HTTP listener 作为 Webhook，不访问 Microsoft 或任何真实通知地址。

- 浏览器：脚本会尝试查找本机 Chrome / Edge / Chromium；也可以设置 `E2E_BROWSER_PATH=/path/to/chrome`。若没找到，会使用 Playwright 自带 Chromium，需要先运行 `pnpm exec playwright install chromium`（或 `pnpm --filter @rewards-console/server exec playwright install chromium`）。
- 可选环境变量：`E2E_HEADED=1`（看着它跑）、`E2E_SCREENSHOT_DIR=...`（保存关键步骤整页截图）、`E2E_VERBOSE=1`（输出服务端日志）、`E2E_KEEP_DATA=1`（保留临时数据目录）。失败时会把页面截图与摘要写到 `test-results/e2e-failure.png`。

**本次交付的验证记录（2026-12-20 首次验证；2026-12-21 补充 Docker 部署与全量中文注释/说明复验；2026-12-22 补充 Docker 真实模式远程桌面登录，本机 macOS + Node 24）：**

- `pnpm typecheck`：通过。
- `pnpm test`：8 个测试文件、**29 项通过**；覆盖认证与登录冷却、加密与“数据库不出现明文”、账号 CRUD、任务配置、运行互斥/取消/重试/needs_human/每日跳过、调度、总览与积分、通知事件与本地 Webhook、演示数据、远程桌面地址 `liveDesktopUrl` 的配置/拒绝非 http(s) 地址，以及从新版 Rewards 面板解析「可用积分」、搜索/每日活动/日常任务进度、旧搜索配置迁移与新增任务默认设置补齐等。
- `pnpm build`：成功（web 生产包；构建器可能会提示 zod 的注释或 chunk 大小警告，不影响运行）。
- `pnpm e2e`：通过（最后一轮约 30.8 秒）。流程包括：首次 setup → 空态 → 载入演示数据 → 全部页面 → 移动 390px 溢出检查与抽屉导航 → 连接小满 → 立即运行并观察 SSE 日志 → 重试跳过 5 项 → 新增/连接/编辑/配置/删除临时账号 → 新建计划、立即触发、收到本地 `run.succeeded` 通知、停用与删除计划 → Webhook 通知渠道创建/测试/删除 → 时区与并发保存并恢复 → 真实↔演示模式切换（会话重置）→ 修改密码 → 退出 → 旧密码失败 → 新密码登录。结束时 console error 为 0、5xx 为 0，仅有一条预期的“旧密码 401”。
- 中文化复验（2026-12-21）：源码、测试、E2E 脚本、CSS 分区、Dockerfile、Compose 与 `.env.example` 的注释全部改为中文说明；运行日志、内部错误信息、测试标题与 E2E 输出也同步中文化（变量名、命令、配置键与 `MIT` 许可证原文保留）。`pnpm typecheck`、`pnpm build`、`pnpm test`（7 个文件 / 21 项）与 `pnpm e2e`（约 28.6 秒，模式=demo、账号=3、运行=17）复验通过；Docker 镜像已重新构建并重启，容器启动日志为中文且保持 `healthy`。同时修复了演示数据测试对当前时刻的依赖（08:00–12:30 之间的下一次计划应为「午间轻量补跑」，其余时段为次日「每日早晨巡航」）。
- 视觉：桌面 1440×1000 与移动 390×844 的整页截图人工检查；页面无横向溢出，演示模式横幅、空状态、列表状态和移动抽屉都可见。`docs/screenshots/` 里的截图是演示数据+演示模式。
- Docker 部署（2026-12-21，macOS Docker Desktop / Compose v5.1.3 / `linux/arm64`）：在独立 Compose 项目 `rewards-console-verify`（端口 4402 → 容器 4310）上执行 `docker compose up -d --build` 成功，容器通过 `HEALTHCHECK` 达到 `healthy`。用 Playwright 通过容器映射端口完成浏览器全流程：首次 `/setup` 创建管理员 → 空态 → 载入演示数据（3 账号、4 张指标卡、下次计划）→ 打开账号详情连接「小满」→ 立即运行 → 成功收到 4 个步骤与 SSE 实时日志（运行 `succeeded`，+210 积分，无 console error）。`docker compose down` 后重新 `up -d`，原管理员会话仍有效、新浏览器可用原密码登录，账号/运行/积分仍在；按 `docs/DOCKER.md` 的流式 `tar` 备份命令生成备份，`down` + 删除测试卷 + 重新导入并用 `up -d` 启动后，管理员登录与演示数据、运行记录均恢复。测试后清理了独立测试项目/卷。当时未验证容器内真实模式；下方为后续增补。
- Docker 真实模式远程桌面（2026-12-21 ~ 22 增补，`linux/arm64`）：镜像升级为内置 Playwright Chromium 161.0.8219.4（有头 + Headless Shell）、Xvfb、x11vnc、openbox、noVNC/websockify 与中文字体（约 2.9GB，优化前 4.13GB）；入口脚本启动虚拟桌面后应用才就绪。在独立 Compose 项目（4402/6082）用 Playwright 验证：设置页/账号页/账号详情显示「打开远程登录桌面」链接（`liveDesktopUrl` 经 `/api/settings` 返回）；切换到真实模式后点「连接账号」返回 200 与带 noVNC 地址的提示，容器内出现 Xvfb、openbox、x11vnc、websockify 与 Chromium 进程；打开 noVNC 自动连接并显示 1680×1050 远程桌面，截图中 Chromium 已加载中文版 Microsoft Rewards 页面；在 noVNC 画布上点击「登录」成功让远程 Chromium 跳转到 `login.live.com` 的 Microsoft 登录页。随后 Microsoft 页面返回「请稍后重试 / 目前无法使你登录，请稍后重试。」——**未完成真实账号登录，也未验证真实搜索或积分到账**。另验证容器内无头 Chromium 能以持久化 profile 启动并渲染测试页（`HEADLESS_OK`）、容器收到 SIGTERM 约 1 秒内优雅关闭并在重启后恢复健康、真实模式设置保留。测试后清理独立项目；默认项目 `rewards-console` 已用新镜像重启，容器 `rewards-console-rewards-console-1` 在 `127.0.0.1:4310` 与 `127.0.0.1:6080` 运行且 `healthy`，现有命名卷保留（当时为全新首次启动状态 `setupRequired: true`）。
- **登录检测与保存密码自动登录修复（2026-12-22）**：现场确认账号已在 noVNC 的 Rewards 面板登录（页面显示「可用积分」与积分），但控制台仍是「待登录」。定位：新版 Rewards 面板已改为 Next.js 服务端渲染，旧的 `/api/getuserinfo` 会重定向到登录页，旧 `watchLogin` 永远读不到积分。现改为从面板 DOM 的「可用积分 / Available points」读取（`parseAvailablePointsFromText`，新增 3 项测试），登录成功时同步账号积分；同时当账号保存了密码时，`startLogin` 会尝试自动填写邮箱/密码并提交 Microsoft 登录表单（`LIVE_AUTO_LOGIN`，默认开启），遇到验证码/二次验证/失败时回退到手动。验证：把已登录的 profile 复制到独立 Docker 项目并点「连接账号」，约 3 秒内账号从 `unlinked` 变为 `connected`，积分同步为面板值，登录窗口自动关闭（服务端日志 `[真实模式] 账号 … 登录成功`）；用假账号测试自动登录可完成点击登录入口、填写邮箱并等待密码页，超时后安静回退且保留窗口。随后在本机真实账号上确认：两个账号点击「连接账号」后均自动填写登录成功并连接（第二个账号由保存的密码自动提交）。修复后容器已重启；旧登录窗口会被关闭，profile 里保留的登录态可在再次点「连接账号」后直接识别，否则会用已保存密码尝试登录。当前默认容器 `healthy`，保留你的数据卷与 2 个账号、真实模式设置（`setupRequired:false`）。
- **新版 Rewards 任务适配（2026-12-22）**：用户截图显示当前 Rewards 通过「每日活动」的 +10 卡片（3 个/天）与「活动」中的必应搜索 1/1、每日活动 3/3、移动应用签到 0/1 等进度赚取积分，旧的「每日签到」「活动与奖励」与 30 次搜索已过时。已更新任务目录与真实模式：`rewards.daily` 改为每日活动（点击未完成卡片，兼容搜索与测验链接）；`rewards.search` 改为必应搜索打卡，默认只做 1 次，经面板「立即搜索」入口执行，面板已 1/1 时跳过，旧 30/20 默认配置自动迁移为 1；`rewards.activities` 改为活动与连续打卡（读取进度、补做必应搜索与每日活动，移动应用签到、Edge 激活列为手动）。真实账号验证：账号 A 每日活动 1/3→3/3（+20），账号 B 0/3→3/3（+30，含一个测验卡片）；账号 B 经「立即搜索」完成 1 次搜索后进度 0/1→1/1（Rewards 进度有延迟，首次运行可能先返回 `partial`，稍后重跑会识别为已完成并跳过）；两个账号均确认搜索 1/1、每日活动 3/3、活动进度读取成功。独立 Docker 项目用两份真实 profile 连接并运行：4 项全部 `success`（已完成项跳过、活动进度核对通过），积分同步为 25015 / 182。`pnpm typecheck`、`pnpm test`（8 个文件 / 28 项）、`pnpm build`、`pnpm e2e`（约 29 秒，console error 0、5xx 0）通过；文档截图已更新，镜像重建并重启默认容器。
- **日常任务适配与移动应用签到说明（2026-12-22 稍晚）**：新增 `rewards.dailyTasks`（日常任务）并默认启用；已有账号启动时自动补齐缺失的任务行。真实模式读取「日常任务 n/40」，点击未完成的搜索、测验、拼图卡片：搜索卡片打开即完成；必应首页小测验自动依次选择选项、点「下一个」并「查看结果」；拼图卡片打开拼图页等待加载即可计入（实测无需拖拽）。验证：账号 A 日常任务 15/40→40/40（嘻哈的根源 +15、首页小测验 +5、拼图 +5，另 15 已在此前完成）；账号 B 当日「日常任务 0/0」，正确返回跳过成功。移动应用签到确认是 Bing 手机 App 专属：面板「立即签入」的链接是 `https://bingapp.microsoft.com/bing?adjust=…` 的 App 下载落地页，没有网页签到入口，因此无法用桌面 Chromium 自动完成；结果中已明确提示需在 Bing 手机 App 内签到。`pnpm typecheck`、`pnpm test`（8 个文件 / 29 项）、`pnpm build`、`pnpm e2e`（约 30.8 秒，console error 0、5xx 0）通过；截图已更新。

**没有验证的内容：**

- 真实 Microsoft Rewards 登录、真实搜索/积分到账与任何 live 站点行为。Docker 中已能启动 Chromium、通过 noVNC 显示并点击进入 Microsoft 登录页，但本次在登录页收到「目前无法使你登录，请稍后重试」；v1 的 live 仍是实验性适配（见上文），不要把它当成已经可用的自动化产品。
- 外部 Server酱 / PushPlus / Telegram 的真实投递。服务端通知测试与 E2E 使用的是本地 mock HTTP 服务器；只有真实配置后由你自行验证。
- 公网 HTTPS、反向代理、第三方身份接入等部署环境——v1 只提供单管理员本地 Cookie 登录，部署时应限制访问来源并做 HTTPS。
- Docker 的 HTTPS 反向代理示例（Nginx/Caddy）与 noVNC 反向代理未在本机端到端验证；其它架构（如 `linux/amd64`）的镜像构建也未在本机验证。部署相关限制与已验证范围见 [`docs/DOCKER.md`](docs/DOCKER.md#9-已验证记录)。

## HTTP API 速览

所有接口返回 JSON（SSE 除外），错误统一为 `{ "error": { "code", "message" } }`。除 `/api/health` 与 `/api/auth/{status,setup,login}` 外，都需要有效的会话 Cookie；写请求若带 `Origin`，必须与当前 Host 同源。完整字段与校验规则见 [`docs/SPEC.md`](docs/SPEC.md) 与 `packages/contracts/src/index.ts`。

| 分组 | 主要接口 |
| --- | --- |
| 公共 / 认证 | `GET /api/health` · `GET /api/auth/status` · `POST /api/auth/setup` · `POST /api/auth/login` · `POST /api/auth/logout` · `POST /api/auth/password` |
| 账号 | `GET/POST /api/accounts` · `GET/PATCH/DELETE /api/accounts/:id` · `POST /api/accounts/:id/connect` · `POST /api/accounts/:id/disconnect` |
| 任务配置 | `GET /api/tasks` · `PUT /api/accounts/:accountId/tasks/:taskId` |
| 运行 | `GET/POST /api/runs` · `GET /api/runs/:id` · `GET /api/runs/:id/stream`（SSE：`snapshot` / `update` / `done`） · `POST /api/runs/:id/cancel` · `POST /api/runs/:id/retry` |
| 计划 | `GET/POST /api/schedules` · `PATCH/DELETE /api/schedules/:id` · `POST /api/schedules/:id/trigger` |
| 概览 / 积分 | `GET /api/overview` · `GET /api/points?days=7|30|90` |
| 通知 | `GET/POST /api/notifications` · `PATCH/DELETE /api/notifications/:id` · `POST /api/notifications/:id/test` |
| 设置 / 演示 | `GET/PATCH /api/settings` · `POST /api/demo/seed` |

补充：`GET /api/accounts/:id` 返回 `{account, tasks, recentRuns}`；`POST /api/accounts/:id/connect` 返回 `{account, message}`；`GET /api/runs/:id/stream` 的事件数据是包含 `run / steps / logs / generatedAt` 的完整快照，终态会发送 `done` 并关闭。

## 安全设计

- 首次启动生成 `data/master.key`（32 字节随机、0600 权限）；账号密码、TOTP 密钥与通知配置用 AES-256-GCM 加密保存，API 永不返回明文，只返回 `hasPassword` / `hasTotp` / `configuredFields`。
- 管理员密码使用 scrypt 哈希，数据库不保存明文；会话令牌只在 Cookie 中出现，数据库存 SHA-256。Cookie 为 HttpOnly、SameSite=Lax、Path=/、7 天，生产 HTTPS 请设置 `COOKIE_SECURE=true`。
- 修改密码后其它会话失效并为当前浏览器换发新会话；登录失败 5 次会冷却 60 秒（有测试覆盖）。首次 setup 只能成功一次。
- 所有写接口用 Zod 校验输入；`/api/schedules` 的 cron、`/api/accounts` 的时区/语言等都在服务端验证；通知 Webhook 仅允许 HTTP(S)。
- 这是单管理员、局域网/自托管优先的 v1：没有多用户/RBAC、2FA 登录、审计日志、速率限制全覆盖，也没有“忘记密码”的邮件通道。请只在你信任的机器上运行，默认保持监听 `127.0.0.1`；对公网使用时请在可信的反向代理后面提供 HTTPS，并自行加访问控制。
- 本项目的真实模式只有 Playwright 持久化 profile 的手动登录，不包含验证码绕过、指纹伪装、代理轮换或规避风控。能否登录、是否被要求验证由 Microsoft 决定。

## 项目结构

```text
rewards-console/
├─ apps/
│  ├─ server/
│  │  ├─ src/
│  │  │  ├─ app.ts, index.ts, config.ts, app-context.ts
│  │  │  ├─ db/database.ts                 # SQLite schema（WAL、外键、迁移版本）
│  │  │  ├─ lib/{crypto,errors,event-bus,time}.ts
│  │  │  ├─ routes/{auth,accounts,tasks,schedules,runs,notifications,system}.ts
│  │  │  ├─ services/                      # auth、settings、accounts、task-settings、runs、scheduler、points、overview、notifications、demo-seed
│  │  │  ├─ tasks/{catalog,demo-executor,live-runtime,types}.ts
│  │  │  └─ tests/                         # Vitest 集成测试（8 个文件 / 29 项）
│  │  └─ package.json
│  └─ web/
│     ├─ src/
│     │  ├─ App.tsx, main.tsx, styles.css  # 路由、鉴权门禁、自研设计系统
│     │  ├─ components/                    # AppShell、RunDialog、AccountDialog、ScheduleDialog、NotificationDialog、Charts、status、ui…
│     │  ├─ pages/                         # Overview、Accounts、AccountDetail、Tasks、Schedules、Runs、RunDetail、Points、Notifications、Settings、Auth、NotFound
│     │  └─ lib/                           # fetch wrapper、格式化、常量、cn
│     ├─ public/favicon.svg
│     └─ vite.config.ts
├─ packages/contracts/src/index.ts         # 前后端共享的 Zod 输入 schema 与 TypeScript 类型
├─ scripts/e2e.mjs                         # 自包含 Playwright 生产构建 E2E
├─ docs/{SPEC,PLAN}.md                     # 设计规格（含 §10 实现对照）与计划
├─ docs/DOCKER.md                          # Docker 部署、备份/恢复、升级、反代与排障指南
├─ docs/screenshots/                       # 演示数据截图（不是产品数据）
├─ docker/entrypoint.sh                    # 容器入口：Xvfb、openbox、x11vnc、noVNC，再启动应用
├─ Dockerfile, compose.yaml, .dockerignore
├─ .env.example, .gitignore, LICENSE
├─ package.json, pnpm-lock.yaml, pnpm-workspace.yaml, tsconfig.base.json
└─ data/                                   # 运行时数据，gitignored
```

## 已知限制

- 真实模式仍为实验性；已验证登录、每日活动、必应搜索打卡、活动进度读取与日常任务（搜索/测验/拼图）。移动应用签到（Bing 手机 App 专属）与 Edge 激活需手动完成；站点改版或选择器变化时会如实失败，不会伪装成功。不保存失败截图。
- Docker 镜像内置 Chromium + Xvfb + noVNC，可完成真实模式的手动登录；但真实登录本身仍取决于 Microsoft 的登录与验证流程。本次验证中打开 Microsoft OAuth 登录页后，页面返回「目前无法使你登录，请稍后重试」，未能完成真实账号登录（详见验证记录）。noVNC 无登录密码且可操作已登录的浏览器，必须保持回环绑定或放在受保护的隧道/VPN 后。
- 运行在同一个 Node 进程内异步执行，没有独立 worker 或容器级隔离；服务崩溃会把正在运行的条目标成 `interrupted`，重启后队列会继续。意外的单任务异常会被捕获并如实记录，但任务执行器的隔离级别有限。
- 账号密码用于真实模式连接时的一次自动填写/提交尝试（可用 `LIVE_AUTO_LOGIN=false` 关闭）；遇到验证码、二次验证、风控或表单改版时仍需手动完成。TOTP 密钥只做加密保存，暂不自动生成验证码；程序不会绕过验证码。
- 单管理员、单节点，无多用户/角色；没有找回密码流程；无计划执行历史表（运行自身带 `trigger` 与 `scheduleId`）；通知无投递历史、无重试队列。
- 时区/日期边界按设置时区或账号时区计算，但所有展示都使用运行环境的 `Intl` 时区数据；极少数时区名称在旧系统上可能不被识别。
- 项目默认以演示模式面向本地自托管；直接暴露到公网之前，请自行按部署环境做 HTTPS、防火墙、备份和访问控制（包括 noVNC 的访问控制），并自行确认 Microsoft 条款及风险。

## 文档与许可

- 设计规格与验收依据：[`docs/SPEC.md`](docs/SPEC.md)（开头为设计，文末 §10 是实现对照）
- 实施计划与结果：[`docs/PLAN.md`](docs/PLAN.md)
- 共享契约（DTO / 输入 schema）：[`packages/contracts/src/index.ts`](packages/contracts/src/index.ts)
- 许可证：[MIT](LICENSE)
