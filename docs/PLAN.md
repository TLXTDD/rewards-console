# Rewards Console v1 — 实施计划

> **2026-12-22 live-only 更新**：演示模式（演示执行器、演示种子、`mode` 设置、`/api/demo/seed`、前端模式切换/横幅与相关测试）已彻底移除；应用只保留 Playwright Chromium 浏览器自动执行。通知由 4 种扩展为 14 种。下方原始计划与历史执行记录保留作背景，其中涉及演示模式的内容不再代表当前产品。最新结果见文末「2026-12-22 live-only 与通知渠道扩展」。

- 规格依据：`docs/SPEC.md`；用户已确认全栈自研并批准「开始吧」。
- 目标：交付一个可在本地运行、可操作、可测试的全栈 MVP。
- 范围边界：`docs/SPEC.md` 第 1 节；v1 不引入多用户、微服务、Redis 或 Postgres。
- 技术栈：Node 24、pnpm workspace、TypeScript、Fastify、better-sqlite3、croner、React 19 + Vite、Zod。
- 基线：当前 workspace 没有 `rewards-console` 产物；不修改同目录下不相关项目。
- 兼容边界：全新项目，无旧接口需要兼容。
- TDD Route：`off` / `skipped` —— 用户没有要求严格 TDD；仍为高风险核心编写针对性回归测试与验证。
- 验证：服务端 Vitest 集成测试、`pnpm typecheck`、`pnpm build`、生产服务 + Playwright 桌面/移动 UI 冒烟、最终 diff 审阅。
- 执行方式：inline（任务间共享同一 schema、类型和 UI 状态，拆给多个代理反而增加协调成本）。

## 步骤

### 1. 文档与项目骨架

- 写入 `docs/SPEC.md`、`docs/PLAN.md`、README 初始说明。
- 建立 pnpm workspace、根 package.json、tsconfig 基线、gitignore、env 示例。
- 安装依赖，确认 better-sqlite3 在当前 Node 24 可用。

验证：空骨架 `pnpm install` 成功，Node 能打开 SQLite 数据库。

### 2. 共享契约

- `packages/contracts/src/index.ts`：Zod 输入 schema、公共联合类型、DTO 类型、任务配置字段描述类型。
- 统一命名：HTTP JSON camelCase；数据库 snake_case，由映射函数转换。

验证：server 与 web typecheck 引用同一套类型。

### 3. 服务端基础

- `config.ts`：仓库根、data 目录、端口、host、cookie secure、demo 延迟等。
- `db/database.ts` + `migrations.ts`：WAL、外键、建表、迁移版本。
- `lib/crypto.ts`：AES-256-GCM、scrypt、随机 token、主密钥文件。
- 认证：首次 setup、登录 cookie、会话表、退出、改密、失败冷却、auth guard。
- 设置表与设置服务（demo 默认模式、时区、最大并发）。

验证：临时 dataDir 下的 auth 集成测试；数据库不出现明文秘密。

### 4. 任务、运行与积分

- `tasks/catalog.ts`：5 个任务元数据、配置字段校验。
- `tasks/demo-executor.ts`：确定性模拟步骤与积分，支持 delay 注入。
- `tasks/live-executor.ts`：Playwright 本机 profile 的登录与任务适配骨架；任何无法确认的点返回明确错误，不伪造成功。
- `services/runs.ts`：运行入队、账号互斥、顺序执行、幂等 completions、结果状态机、积分更新、日志、SSE 事件、取消、重试、启动恢复、重试/取消。
- `services/points.ts`：快照与按天聚合。
- `lib/event-bus.ts`：按 run 订阅，并在写日志/状态变化后发布完整 detail。

验证：运行成功、二次跳过、needs_human、取消、重试的集成测试。

### 5. 计划、总览、通知、演示数据

- `services/scheduler.ts`：croner 重建、nextRunAt、触发解析账号/任务、忙碌跳过。
- `services/overview.ts`：今日、成功率、注意力名单、最近运行、今日账号完成状态。
- `services/notifications.ts`：四种渠道、配置加密、从不回传明文、test 与事件派发。
- `services/demo-seed.ts`：幂等（无账号时才可）生成 3 账号 + 30 天积分 + 历史运行 + 2 计划。
- 管理 API 路由与错误处理器；公开 health。

验证：调度、overview、通知、种子数据的测试；本地 mock HTTP 验证通知。

### 6. 自研 Web 管理台

- `styles.css` 设计系统：深松绿 + 青柠、纸面背景、响应式、模态框、表格、浮层、toast、骨架。
- `lib/api.ts`：fetch wrapper、错误解析。
- `AppShell`：桌面侧栏 + 移动导航、模式横幅、全局运行入口、用户菜单。
- 登录与 setup。
- 页面：Overview、Accounts(+ detail)、Tasks、Schedules、Runs、Run detail (SSE)、Points、Notifications、Settings。
- 自绘 SVG 图表（面积折线、sparkline）、时间/状态/时长格式化。
- 在真实 API 上跑通全部写操作；错误 toast；空状态；键盘支持。

验证：Vite build + typecheck；Playwright 流程。

### 7. 运行、文档与交付

- README：用途、合规风险、快速开始、demo/live 模式、环境变量、API概要、项目结构、测试命令、备份说明、live 限制。
- `.env.example`、Dockerfile、compose.yaml、Docker healthcheck。
- 起生产构建服务，执行 Playwright 脚本走完整用户流程，截图目检桌面与手机。
- 修正问题，检查 git diff/状态，最终用中文汇报：已可用的内容、真实模式边界、启动方式。

## 风险与停止条件

- better-sqlite3 无 Node 24 预编译时：优先使用 Node 24 内置 `node:sqlite` 实现同 schema，保持接口不变。
- 真实 Microsoft 登录/站点行为无法在无账号 CI 验证：不得把未验证的 live 结果包装为成功；明确区分 demo 与 live，README 和界面说明实验性。
- 模拟数据：demo 模式所有数据/积分必须标为模拟；顶部横幅常驻。
- 安全：任何凭证值都不能出现在 API 响应、日志或测试快照；发现泄露即停止并修复。
- 不执行真实通知发送测试到用户端点；只发到本地 mock server。

## 执行结果（2026-12-20，Docker 部署于 2026-12-21 补充验证）

- 已完成：契约、服务端（认证/账号/任务/运行/调度/积分/通知/设置/演示数据）、自研 Web 管理台（10 个页面 + 登录/初始化 + 任务抽屉 + 实时 SSE 运行详情）、README、Dockerfile、compose.yaml、Docker healthcheck、生产构建 E2E。
- 验收：`pnpm typecheck` 通过；`pnpm test` 7 个文件 / 21 项通过；`pnpm build` 成功；`pnpm e2e` 全流程通过（1440px 桌面 + 390px 移动、SSE、重试跳过、账号/任务/计划/通知/设置写操作、密码/退出登录）；桌面与移动截图目检无横向溢出。
- Docker 部署验收（2026-12-21）：独立 Compose 项目 `docker compose up -d --build` 构建、启动并达到 healthy；浏览器通过映射端口完成 setup、载入演示数据、连接小满、立即运行与 SSE 日志成功；`down` 后用新浏览器登录验证命名卷数据保留；按 `docs/DOCKER.md` 的 stop + 流式 tar 备份、清卷、流式恢复、`up -d` 验证管理员与演示数据恢复；清理测试项目后默认项目 `rewards-console` 已以全新首次启动状态运行在 `127.0.0.1:4310`。`docker compose config`、`.env` 端口覆盖有效；文档见 `docs/DOCKER.md`。
- 中文化复验（2026-12-21）：源码、测试、E2E 脚本、CSS、Dockerfile、Compose、`.env.example` 的注释，以及运行日志、内部错误信息、测试标题、E2E 输出均改为中文说明；变量名、命令、配置键、品牌名与 `LICENSE` 原文保留。`pnpm typecheck`、`pnpm build`、`pnpm test`（7 个文件 / 21 项，含修复了一个依赖当前时刻的 `nextSchedule` 断言）与 `pnpm e2e`（约 28.6 秒、17 次运行、console error 0、5xx 0）通过；Docker 镜像重新构建并重启，容器日志为中文且为 healthy，数据卷仍为全新首次启动状态。
- 与计划的命名差异：live 实现位于 `apps/server/src/tasks/live-runtime.ts`；没有独立 `live-executor.ts` 或 `live-login.ts`；运行是进程内异步（无 worker 子进程）。
- Docker 真实模式增补（2026-12-21 ~ 22）：镜像内置 Playwright Chromium（有头 + Headless Shell）、Xvfb、x11vnc、openbox、noVNC/websockify 与中文字体；`docker/entrypoint.sh` 先启动虚拟桌面再启动应用；`LIVE_DESKTOP_URL` 经 `/api/settings` 暴露，账号页/账号详情/设置页显示远程登录入口；真实模式连接提示改为引导 noVNC；`/api/settings` 新增 `liveDesktopUrl`（2 项测试覆盖）。独立 Compose 项目验证：设置/账号/详情远程链接正确，连接后 Chromium 在 Xvfb 中打开 Rewards 页面，noVNC 自动连接并可点击进入 Microsoft 登录页；容器内 Headless Chromium 持久化 profile 渲染成功；SIGTERM 优雅退出、重启恢复 healthy；镜像优化至 2.88GB（初版 4.13GB）。`pnpm typecheck`、`pnpm build`、`pnpm e2e`（约 26 秒，console error 0、5xx 0）通过。**Microsoft 登录页在本次环境返回「目前无法使你登录，请稍后重试」，未完成真实账号登录。**
- 登录检测与自动登录修复（2026-12-22）：用户反馈在 noVNC 中已登录但控制台仍显示待登录，且保存密码未用于登录。诊断确认新版 Rewards 面板改为 Next.js 服务端渲染，旧 `/api/getuserinfo` 已重定向登录页，旧 watcher 读不到积分。修复：从面板 DOM 的「可用积分 / Available points」解析积分（`parseAvailablePointsFromText`，3 项测试），`watchLogin` 登录成功后同步积分；保存密码时自动尝试填写/提交 Microsoft 登录表单（`LIVE_AUTO_LOGIN` 可关闭），验证码/二次验证/超时回退手动。验证：已登录 profile 复制到独立 Docker 项目，点「连接账号」约 3 秒变为 `connected`、积分同步为面板值；假账号自动登录走到填写邮箱并等待密码页，超时后保留窗口；`pnpm typecheck`、`pnpm test`（8 个文件 / 26 项）、`pnpm build`、`pnpm e2e`（约 26 秒）通过；镜像重建并重启默认容器，数据卷保留（2 个账号、真实模式；第一个账号 profile 重启后仍保持登录态，第二个需重新登录）。真实账号的完整自动登录仍受 Microsoft 验证/风控影响，未做真实密码自动提交验证。
- 新版 Rewards 任务适配（2026-12-22）：用户指出当前 Rewards 通过「每日活动」与「活动」赚积分、搜索只需 1 次，旧「每日签到」「活动与奖励」与 30 次搜索已不匹配。任务目录与真实模式更新：`rewards.daily`→每日活动（点击 +10 卡片，兼容搜索与测验链接）；`rewards.search`→必应搜索打卡（默认 1 次，经面板「立即搜索」入口，搜索 1/1 时跳过，旧 30/20 默认配置自动迁移为 1）；`rewards.activities`→活动与连续打卡（读取搜索/每日活动/移动应用进度，补做网页可完成项，移动应用签到与 Edge 激活列为手动）。演示执行器与种子同步为默认 +63（30+3+30）。真实账号验证：账号 A 每日活动 1/3→3/3（+20），账号 B 0/3→3/3（+30，含测验卡片）；账号 B 搜索 0/1→1/1（经「立即搜索」；进度更新有延迟，首次可能返回 `partial`）；两个账号均确认搜索 1/1、每日活动 3/3、活动进度读取成功；独立 Docker 项目连接并运行 4 项全部 `success`，积分同步为 25015 / 182。`pnpm typecheck`、`pnpm test`（8 个文件 / 28 项）、`pnpm build`、`pnpm e2e`（约 29 秒，console error 0、5xx 0）通过；文档截图已更新；镜像重建并重启默认容器。
- 日常任务适配与移动应用签到说明（2026-12-22 稍晚）：新增 `rewards.dailyTasks`「日常任务」（第五个任务，默认启用；启动时为已有账号补齐缺失任务行）。真实模式读取「日常任务 n/40」，点击未完成的搜索、测验、拼图卡片：搜索卡片打开即完成；必应首页小测验自动依次选选项、点「下一个」/「查看结果」；拼图卡片打开等待加载即可计入。真实账号验证：账号 A 15/40→40/40（嘻哈的根源 +15、小测验 +5、拼图 +5），账号 B 0/0 正确跳过。移动应用签到确认是 Bing 手机 App 专属：面板「立即签入」链接为 `bingapp.microsoft.com` 的 App 下载页，网页没有签到入口，桌面 Chromium 无法自动完成；结果与 UI 已明确提示需在 Bing 手机 App 内签到。演示执行器与种子更新为 5 任务、默认 +103；`pnpm typecheck`、`pnpm test`（8 个文件 / 29 项）、`pnpm build`、`pnpm e2e`（约 30.8 秒，console error 0、5xx 0）通过；截图已更新。
- 未验证：真实 Microsoft 账号登录与积分到账（live 模式仅实验性，只适配会话体检与桌面搜索，其他任务明确失败；Docker 中可打开登录页但本次未登录成功）；非 `linux/arm64` 架构的 Docker 构建；Nginx/Caddy HTTPS 反向代理与 noVNC 反向代理的端到端实测。
- 交付校正：模式切换任一方向都会重置账号会话；v1 不保存失败截图；详情见 `docs/SPEC.md` §10 与 README。

## 2026-12-22 live-only 与通知渠道扩展

- **移除演示模式**：删除 `tasks/demo-executor.ts`、`services/demo-seed.ts`；移除 `APP_MODES`/`AppMode`、`SettingsDto.mode`/`demoSeedAvailable`、`TaskContext.mode`/`phaseMs`、`DEMO_DELAY_MS`、`POST /api/demo/seed`、`accounts.connectDemo` 及模式切换重置逻辑；`RunManager` 始终通过 `LiveRuntime` 执行（`BuildApplicationOptions.liveRuntime` 仅用于测试注入）。前端删除模式横幅/模式切换/演示数据入口/相关文案，保留「浏览器自动执行 · 实验性」说明与 noVNC 远程登录入口；任务徽标改为「已适配 / 部分支持 / 未适配」。
- **测试改造**：新增 `apps/server/tests/fake-live-runtime.ts`（仅测试用，不访问 Microsoft），`createTestApp` 注入；`system.test.ts` 重写为 live-only 设置校验；运行/计划/账号/通知测试改用 `/connect` + 测试运行器；新增 E2E 专用 `scripts/e2e-server.mts`，`scripts/e2e.mjs` 重写为 live-only 流程（不依赖演示种子/模式切换）。
- **通知渠道**：`NOTIFICATION_TYPES` 扩展为 14 种（Server酱、PushPlus、企业微信、钉钉、飞书、Bark、ntfy、Gotify、PushDeer、Telegram、Discord、Slack、Email SMTP、Webhook）；`NotificationService` 增加字段级可选配置校验、各协议请求构造、钉钉加签、飞书签名、SMTP（nodemailer）、响应业务码检查；前端 `NOTIFICATION_TYPE_OPTIONS`/`NOTIFICATION_FIELDS`/`NotificationDialog`/`NotificationsPage` 支持全部渠道与可选字段。
- **验证**：`pnpm typecheck` 通过；`pnpm test` 8 文件 / **31 项**通过（通知渠道校验/请求格式/SMTP、live-only 设置、运行/调度/通知/解析）；`pnpm build` 通过；`pnpm e2e` 通过（live-only，约 20 秒，账号=2、运行=4、console error 0、5xx 0）。真实账号历史验证见 `docs/DOCKER.md` §9；外部通知渠道真实投递未验证。
- **文档与截图**：README、docs/SPEC.md、docs/DOCKER.md 更新为 live-only 并补充 14 种通知渠道；docs/screenshots 重新生成（E2E 测试运行器，不含真实账号数据）。Docker 镜像重建并重启默认容器（保留 `rewards-console_rewards-data` 卷）；验证记录见 `docs/DOCKER.md` §9。

## 2026-12-23 连接时自动打开远程登录桌面

- **问题**：点击「连接账号」后只能看到提示「请到远程桌面 … 中完成登录」，需要手动复制/点击地址；连接接口返回后再 `window.open` 又容易被浏览器当作弹窗拦截。
- **实现**：新增 `apps/web/src/lib/remote-desktop.ts`。账号页「连接」与账号详情「连接账号 / 重新登录」在点击事件内同步 `window.open('', 'rewards-console-remote-desktop')` 预留标签页（先显示加载占位）；接口成功后导航到 `LIVE_DESKTOP_URL`；同名远程桌面标签页已存在时只聚焦、不刷新；接口失败关闭 `about:blank` 占位页；若弹窗仍被拦截，用 info Toast 提示点击页面上的「打开远程登录桌面」链接。连接接口提示文案改为不依赖复制 URL。
- **文档/测试**：README、`docs/SPEC.md`、`docs/DOCKER.md` 更新操作说明与故障排查；`scripts/e2e.mjs` 增加本地假 noVNC 页面并通过 `LIVE_DESKTOP_URL` 注入，断言连接自动打开标签页、重新登录复用同一标签页。`pnpm typecheck`、`pnpm test`（8 文件 / 31 项）、`pnpm build`、`pnpm e2e`（约 22 秒）通过；截图重新生成。Docker 镜像重建并重启，保留真实数据卷。

## 2026-12-23 GitHub 联合登录、随机错峰计划与通知合并

- **自动登录遇到 GitHub 联合登录页**：`live-runtime.ts` 新增 `advanceLoginToPasswordEntry`。邮箱提交后等待密码框期间，检测到「在 GitHub 上登录」/「其他登录方法」时点击它，在「使用另一种方式登录」页只选择「使用密码」，再交给原有密码填写/提交逻辑；不会选择「使用 GitHub 登录」或通行密钥。模式常量 `OTHER_SIGN_IN_METHODS_PATTERN` / `PASSWORD_SIGN_IN_METHOD_PATTERN` 支持中英文；自动登录日志记录两步选择。通过独立容器 profile 在真实登录页实测：`1931920948@qq.com` 从 GitHub 提示页自动走到「输入你的密码」密码框（未提交真实密码）；`gmail` 账号仍是标准密码页。
- **计划随机错峰（每账号独立时间）**：新增 `schedule-planner.ts`，按 `SHA-256(seed:baseMs:accountId)` 给账号排序并分配互不重叠的秒级时间槽，窗口内随机取秒；工作区默认窗口 30 分钟（0–180）。`schedules` v2 增加 `random_window_seconds` 与 `random_seed`；`scheduled_account_runs` 持久化每个账号的 `run_at`、批次与状态。`ScheduleService` 在自动 cron 的 `currentRun()` 基准上安排 pending，500ms 扫描到点账号并检查账号仍启用/已连接/有任务后入队；到期前计划卡片可预览每账号时间；修改/停用/删除计划会取消 pending 并复查批次；重启继续处理 pending。
- **统一合并通知**：新增 `run_batches` 表与 `runs.batch_id`；计划自动触发/立即触发、多账号「立即运行」（新 `POST /api/runs/batch`，前端 RunDialog 对多账号使用）共享批次。`NotificationService.notifyBatchIfComplete` 等待同批次 pending 清空且无 queued/running 运行后，以 `notified_at` 原子占位，只给每个匹配订阅事件的渠道发一条合并通知；正文含批次名、汇总与每账号结果/跳过原因；单账号运行/重试保持原有一次通知。事件集合按批次内运行合并，混合批次整体事件取 `run.partial` 等。
- **验证**：`pnpm typecheck` 通过；`pnpm test` 9 文件 / **42 项** 通过（计划规划纯函数、真实延迟错峰触发与共享批次、手动/计划批次合并通知、批次部分失败、GitHub 文案匹配+原有 14 渠道/通知/运行/调度）；`pnpm build` 通过；`pnpm e2e` 通过（约 30 秒，账号=2、运行=7，计划卡片显示错峰窗口与各账号时间/编辑对话框、计划与手动 2 账号批次各只收 1 条通知、console error 0、5xx 0）。
- **Docker 部署**：先备份真实 v1 数据库并在副本验证 v1→v2 迁移（2 账号/6 运行保留，新表与列生成）；随后重建镜像并重启默认容器，`healthy`，真实库自动迁移至 v2，账号仍 `connected`、历史运行保留；控制台与 noVNC 200，前端 bundle 含新 UI。
- **未验证**：真实 GitHub 账号在「使用密码」页提交保存密码后的完整登录结果（只验证到密码框）；随机错峰在真实 Rewards 账号上的多日运行（用短窗口与可控基准时间自动化验证）；外部通知渠道真实投递。

## 2026-12-24 中英双语国际化与升级路线图

- **目标**：在不破坏默认中文体验的前提下加入简体中文 / English 双语（界面 + 用户可见服务端内容），并整理下一步功能升级建议（`docs/ROADMAP.md`）。
- **语言设置与偏好**：契约新增 `APP_LANGUAGES`、`AppLanguage`、`SettingsDto.language` 与 `PATCH /api/settings { language? }`（`zh-CN` 默认 / `en-US`），存于 `app_settings.language`（无 schema 变更）。服务端 `i18n.ts` 维护进程级当前语言 `setServerLanguage()`，`SettingsService` 构造/更新时同步；`serverT(zh,en)`、`serverTn`、`accountCount`、`localizeValidationMessage`。Web `I18nProvider`/`useI18n` 用中文原文作 key、`en-*.ts` 提供英文；支持 `{vars}` 与 `{one,other}` 单复数；`localStorage['rewards-console.language']` 与浏览器语言决定未登录初始语言；登录页/初始化页卡片顶部可切换，登录成功时 PATCH 同步；登录后以服务端设置为准；设置页「界面语言」下拉与用户菜单 `切换到 English/中文` 通过 `useLanguageSwitcher` 乐观切换、PATCH、刷新查询、失败回滚；`<html lang>`、`document.title` 同步。
- **前端覆盖**：全部页面/对话框/空态/键盘焦点提示/Toast/aria、任务/状态/触发/渠道/事件/字段标签、常量的原生语言选项；`lib/format.ts` 的绝对/相对时间、时长、数字、`describeCron` 按 locale 格式化；`data-label` 属性替换移动端账号「上次运行：」CSS 伪内容；AuthPage 无服务端语言时的错误改由错误码映射（`INVALID_CREDENTIALS` / `LOGIN_THROTTLED` / `SETUP_*`），并先校验空用户名；TasksPage 英文配置预览改为「标签: 数值」避免 `1searches`；统一 Bing 任务英文名为 `Bing search check-in`；补用户菜单语言项样式与登录页语言按钮样式。
- **服务端覆盖**：任务目录本地化副本（任务名/短描述/说明/分类/预计时间/liveNote/配置字段 label/help/suffix；不修改中文基准数据）；运行摘要/步骤消息/日志/错误/跳过/待人工/取消/重启提示与 `lib/labels.ts` 状态标签；登录/浏览器运行器会话提示与用户可见日志；账号/任务配置/认证/运行/通知/计划校验与 API 错误、`AppError` 默认文案、同源/JSON/404/500 等；计划 pending 的取消/跳过/排队失败原因；14 渠道测试/单运行/批次合并通知标题正文与邮件主题。英文示例：`Completed 5 tasks, +103 points`、`Today's tasks are already complete, skipped 5`、`Rewards Console · Succeeded · 小满`、`Batch: Run now`、`Summary: 2 accounts · succeeded 2`。
- **历史与切换语义**：运行日志/摘要/步骤消息与名称/通知在生成时写入当前语言，切语言不回译旧记录；新运行与通知使用新语言；任务目录与运行 DTO 的 `taskNames` 在读取时按当前语言本地化（步骤 `taskName` 保留创建时语言）；控制台日志（Docker logs）保持中文。
- **测试**：新增 `apps/server/tests/i18n.test.ts`（8 项）：语言持久化/重启恢复、任务目录与配置校验（含错误中英文切换）、英文运行摘要/日志/跳过/待人工/停用及切回中文回归、应用/认证错误、英文单账号与测试通知、英文批次通知、英文计划校验与跳过/取消原因、英文时区与共享契约校验错误。`FakeLiveRuntime` 测试消息改用 `serverT`（E2E 英文运行日志/通知完整；`runs.test.ts` 中文断言不变）。新增 `scripts/check-i18n.mjs` / `pnpm i18n:check`：AST 提取 `t()`/`translate()` 字面量（665 次）与三层词典（common 264 + components 270 + pages 353，跨词典覆盖后 719 条生效词条），检查缺失 key、占位符/单复数一致（`one` 可省略 `{count}`）与英文残留中文（排除 `Server酱`），当前 0 缺失/0 不一致/0 残留。
- **E2E**：`scripts/e2e.mjs` 新增三段英文覆盖：① setup 后英文空状态：用户菜单切 English → 刷新持久化 → 8 页英文标题/空态且无中文残留（允许语言下拉原生 `简体中文`、`Server酱`）→ 用户菜单切回中文；② 登录页切英文、旧密码错误显示英文并由服务端语言同步后的新密码英文登录、概览英文；③ 英文已登录：设置/任务/计划空态/新建计划对话框/通知/积分无中文残留、`2 accounts` 与配置预览格式；切英文后新建运行生成英文跳过摘要/日志 + Webhook 英文单账号通知，英文运行详情/列表无中文残留；用户菜单切回中文并确认英文历史摘要保留；console error 0、5xx 0。当前 E2E：账号=2、运行=8、约 35.7 秒。截图更新中文全部主要页面，并新增 `overview-en/tasks-en/settings-en/run-detail-en/login-en/schedules-en.png`。
- **验证结果**：`pnpm typecheck` 通过；`pnpm test` 10 文件 / 50 项通过；`pnpm i18n:check` 通过；`pnpm build` 通过；`pnpm e2e` 通过（35.7s）。文档 README、SPEC v1.3、DOCKER、ROADMAP、PLAN 更新。
- **Docker 部署**：重建镜像并重启默认容器 `rewards-console-rewards-console-1`（`healthy`）；控制台/ noVNC 均 200；`rewards-console_rewards-data` 保留：2 个真实账号仍 `connected`（25076 / 182）、6 条历史运行、0 计划/批次；schema 仍 v2、`app_settings` 未写 language 时默认 `zh-CN`；线上 bundle 含 `Interface language`、`Let it tell you the result`、`rewards-console.language` 等英文词典与切换代码。重启关闭了当时可能打开的登录窗口，已连接状态保留，需要登录时点「重新登录」即可（新版仍支持 GitHub 联合登录自动走密码）。
- **未验证 / 边界**：仅简体中文与 English；繁中/日文等仅账号浏览器 locale；未在真实 Rewards 账号上运行英文生成（服务端英文测试 + E2E 覆盖）；外部渠道真实投递、真实 GitHub 密码提交、多日随机错峰、非 arm64 构建等既有未验证项保持。路线图建议（通知 outbox 重试/投递记录、失败截图与续跑、多用户/TOTP/审计、账号级排程、备份恢复等）记录在 `docs/ROADMAP.md`，待用户选择后实施。

## 2026-12-25 计划运行检测掉登录自动重新登录

- **需求**：计划任务运行时如果检测账号掉登录，自动重新登录，不再直接停在待人工或整轮失败。
- **行为范围**：仅 `trigger='schedule'`（cron 自动触发与计划「立即触发」）；不带计划的手动「立即运行」与「重试」不自动重登。自动重登要求账号保存了密码且 `LIVE_AUTO_LOGIN` 未设为 `false`；TOTP 仍不自动生成，验证码/二次验证/通行密钥不绕过。每次计划运行最多自动重新登录 1 次、最多重试当前任务 1 次。
- **运行器（`tasks/live-runtime.ts`）**：`LiveRuntime` 新增 `canAutoRelogin(account)`（未关闭、自动登录开启、`hasPassword`）与 `relogin(account, { signal })`。`PlaywrightLiveRuntime.relogin` 用独立无头 Chromium 打开同一 profile，复用 `attemptAutoLogin`（含 GitHub 联合登录页「其他登录方法→使用密码」）填写保存密码，再轮询 Rewards 面板读取已登录积分（约 45 秒；取消信号关闭 context）；成功写回 `connected`、积分与会话提示；失败返回 `disabled/no_password/login_window_open/browser_error/sign_in_failed/challenge/timeout/aborted` 与本地化消息。新增 `detectSignInChallenge`（OTP 输入框 / 输入代码 / 二次验证保护 / 通行密钥等）与 `detectSignInError`（账号或密码不正确等中英文）避免误判与空等；`attemptAutoLogin` 改为返回 `submitted | already_signed_in | no_login_entry | failed`（`startLogin` 调用方仍忽略结果，连接时行为不变）；`no_login_entry` 在自动重登时继续轮询而非立即失败。
- **运行管理（`services/runs.ts`）**：
  - 公开 `canAutoRelogin(accountId)` 供调度器判定；`tryScheduledAutoRelogin` 记录「检测到登录失效，正在尝试自动重新登录…」/ 结果 / 失败日志。
  - 前置检查：计划运行遇到 `needs_human`/`expired` 且 `canAutoRelogin` 为真，先自动重登；成功刷新账号继续建会话执行全部步骤，失败写 `session_message`/`needs_human` 并 `finishEarly('needs_human')`（所有步骤 skipped、原因含「本轮任务未执行」）；取消则 `finalizeCancelled`。
  - 运行中：任务返回 `needs_human` 且 `reason='login'` 时，若本次未尝试过：关闭当前 `liveSession` 释放 profile → `relogin`（带取消信号）→ 成功则刷新账号、重新 `createSession`、记「自动重新登录成功，正在重试当前任务…」并重试当前任务（不重复写开始日志；`started_at` 不变）；重试后再次掉登录不再尝试；失败将 outcome 作为 `needs_human` 结果（`challenge` 保留 reason）并停止后续步骤。自动重登后无法重开浏览器则 `needs_human` 并说明；未保存密码/自动登录关闭时记一条说明后按原逻辑待人工。自动重登成功/失败均不单独通知，仍由批次完成通知统一发送；失败原因进入合并通知。
- **调度（`services/scheduler.ts`）**：`resolveTargets` 与到期扫描统一使用 `isScheduledTarget`：已连接启用账号，或 `needs_human`/`expired` 且启用、满足 `runs.canAutoRelogin` 的账号；`unlinked`/无保存密码/`LIVE_AUTO_LOGIN=false` 始终跳过。可自动恢复账号进入 `accountNextRuns` 预览并可持有 pending；到点正常入队并由 RunManager 预检查重登（日志注明「将尝试自动重新登录」）。`triggerNow` 同样包含（其运行也是 `trigger=schedule`）。无 schema 或 API 契约变化。
- **测试与 i18n**：`tests/scheduled-relogin.test.ts` 7 项（运行中掉登录自动重登并重试成功且只尝试一次；重登失败 challenge → `needs_human` 英文日志/摘要且不再试；重登成功重试再次掉登录不二次尝试；待人工账号纳入计划预览/到点扫描并预检查重登成功；预检查失败全步骤跳过；未保存密码/unlinked/关闭自动登录不纳入计划；手动运行与重试不自动重登）。`live-runtime.test.ts` +3（验证挑战/错误识别、准入与 `LIVE_AUTO_LOGIN=false`）。`FakeLiveRuntime` 新增 `autoReloginEnabled`、`expireLoginOnce`、`reloginOutcome`、`reloginCalls`，默认关闭保持旧用例。`i18n:check` 仍为 665 调用 / 719 生效词条、0 缺失 / 0 占位符错误。前端更新设置页自动执行说明、计划对话框与计划页目标账号/可执行账号文案（中英同步），无新增控件。
- **E2E**：仅 `scripts/e2e-server.mts` 注册需登录 Cookie 的 `/api/__e2e/scheduled-relogin`（生产入口不注册）。`scripts/e2e.mjs` 创建小满时保存密码（`hasPassword=true`），计划步骤中清除小满今日单条 `session.check` 完成记录并模拟下一次执行掉登录 → 计划立即触发 2 账号 → 小满自动重登、重试会话体检成功、已完成的搜索仍跳过、账号保持 `connected`、日志含检测/重登/重试/结果、Webhook 仍只收到 1 条合并 `run.succeeded`；截图 `14-auto-relogin-run.png` 已加入 README；最终仍账号=2、运行=8、英文与既有流程全部通过。
- **验证结果**：`pnpm typecheck` 通过；`pnpm test` **11 文件 / 60 项** 通过；`pnpm i18n:check` 通过；`pnpm build` 通过；`pnpm e2e` 通过（38.4s，账号=2、运行=8，console error 0、5xx 0；`14-auto-relogin-run.png` 与最新中英文截图已更新）。README、SPEC v1.4、DOCKER、ROADMAP、PLAN 更新。
- **Docker 部署**：`docker compose up -d --build` 重建镜像并新建/启动默认容器（原容器在间隔期间已不存在，命名卷保留）；`healthy`，控制台/noVNC 200。命名卷数据保留：schema v2、2 个真实账号均 `connected`、均有保存密码、未保存 TOTP（自动重登条件满足）、积分 25076 / 182、6 条历史运行、0 个计划/批次、无 `language` 设置（默认 zh-CN）。线上前端 bundle 含自动重登设置说明；生产服务端不含 E2E 测试接口。容器重建关闭了当时可能打开的登录窗口；需要登录时点「重新登录」即可（仍会自动走密码登录）。
- **未验证 / 边界**：带真实密码的完整自动重登未在真实 Microsoft 页面跑（沿用已验证到密码页的表单流程，避免重复提交真实凭据/触发风控）；验证码、二次验证/TOTP、通行密钥、密码错误与超时均转为人工；手动/重试不自动重登；待人工账号满足条件会在后续每次计划尝试一次，长期验证失败需手动处理或关闭 `LIVE_AUTO_LOGIN`；重试当前任务会从该任务开头重跑（按站点幂等与每日完成口径跳过已完成项）。
