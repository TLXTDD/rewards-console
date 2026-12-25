# Rewards Console — Docker 部署指南

面向希望把 **Rewards Console / 奖励控制台** 部署在自己的 Docker 主机、NAS 或云服务器上的用户。默认使用 `docker compose` 一条命令完成构建和启动；数据落在 Docker 命名卷里，升级与重建容器不会丢数据。

> **2026-12-22 更新：演示模式已彻底移除。** 应用现在只有浏览器自动执行一种运行方式，设置接口不再有 `mode` / `demoSeedAvailable`，`/api/demo/seed` 已删除；通知渠道扩展为 14 种。本文档下方“已验证记录”中较早涉及演示模式/模式切换的条目仅作历史记录，操作说明已按 live-only 更新。
>
> **2026-12-23 更新：** 自动登录遇到「在 GitHub 上登录」页会先点「其他登录方法」→「使用密码」；计划新增随机错峰窗口与各账号独立时间（默认 30 分钟，可设 0–180 分钟）；计划与多账号立即运行改为整批合并成一条通知。数据库自动迁移到 schema v2（先备份再升级）。
>
> **2026-12-24 更新：** 新增 **简体中文（默认）/ English 双语**：登录页/初始化页、设置页与右上角用户菜单可切换；界面、任务说明、运行日志/摘要、会话提示与外发通知随当前语言生成（历史记录保留原语言）。语言只存于现有 `app_settings.language`，无新环境变量、无需数据库迁移，`docker compose up -d --build` 重建即可。
>
> **2026-12-25 更新：** 计划运行（cron 自动触发与计划「立即触发」）中若检测到账号掉登录，且账号保存了密码、未关闭自动登录，会自动重新登录一次并重试当前任务；仍不自动生成 TOTP，也不绕过验证码/二次验证/通行密钥。无新环境变量或数据库迁移，重建镜像即可。

> **先确认范围**
>
> - 这个镜像完整包含：Web 管理台、Fastify API、SQLite、调度器、浏览器自动执行、通知与所有管理功能，并内置 **Playwright Chromium（含无头 shell）、Xvfb 虚拟显示、x11vnc、noVNC/websockify 与中文字体**。
> - **浏览器自动执行在容器内使用**：点「连接账号」后，Chromium 会在容器内的虚拟桌面中打开；你用浏览器打开远程登录桌面（noVNC，默认 `http://127.0.0.1:6080/vnc.html?autoconnect=true&resize=scale`）。若账号保存了密码，程序会自动尝试填写并提交 Microsoft 登录表单；验证码、二次验证或自动填写失败时由你**手动**完成。真实任务使用 Chromium 运行（默认无头）；站点适配仍是实验性的，能否登录与是否被要求验证由 Microsoft 决定。
> - **noVNC 没有内置登录密码**，默认只绑定宿主回环 `127.0.0.1:6080`。远程服务器请用 SSH 隧道（推荐）或受保护的 VPN/反向代理访问；**不要把它直接暴露到公网**，否则任何能访问该端口的人都能操作你已登录 Microsoft 的浏览器。
> - 自动执行 Rewards 任务可能违反 Microsoft 使用条款并带来账号风险；本镜像不包含验证码绕过、指纹伪装或代理轮换。使用前请自行阅读 README 的风险说明。

## 1. 前置条件

- Docker Engine 24+（或 Docker Desktop），带 `docker compose` v2 插件。本仓库使用 `docker compose`（带空格）命令。
- 构建镜像需要网络：拉取 `node:24-bookworm-slim`、Debian 包、npm/pnpm 依赖、Playwright Chromium 与系统库以及 noVNC/VNC 组件；镜像较大（本机 `linux/arm64` 实测约 2.9GB），首次构建也更久。**运行任务需要容器能访问 `rewards.bing.com` / `login.live.com` / `bing.com`，使用外部通知渠道也需要外网**；没有演示/模拟模式。
- 默认只映射宿主回环：`127.0.0.1:4310`（控制台）与 `127.0.0.1:6080`（noVNC 远程登录桌面）。远程访问控制台请看[反向代理与 HTTPS](#6-反向代理与-https)；远程访问 noVNC 请看[远程主机如何打开 noVNC](#远程主机如何打开-novnc)。
- 镜像按 Docker 主机架构构建（例如 Apple Silicon 上是 `linux/arm64`，常见云服务器是 `linux/amd64`）。本机验证环境是 macOS Docker Desktop（`linux/arm64`）；其它架构走同一份 Dockerfile，生产前请先在目标主机执行下面的健康检查步骤。
- 浏览器自动执行需要一个有 Microsoft 账号的浏览器登录环境；请确认你了解账号风险。账号保存的密码只用于在登录窗口自动尝试填写/提交（`LIVE_AUTO_LOGIN=false` 可关闭）；遇到验证码、二次验证或风控时仍由你本人在 noVNC 远程桌面中完成，TOTP 暂不自动生成，程序不会绕过验证。

## 2. 一键启动（推荐）

在仓库根目录（`rewards-console/`）：

```bash
docker compose up -d --build
```

等待构建完成并启动容器：

```bash
docker compose ps
# 期望看到 STATUS 列最终为 Up ... (healthy)
curl -fsS http://127.0.0.1:4310/api/health
# {"ok":true,"version":"0.1.0"}
```

然后打开 **http://127.0.0.1:4310**。

- 第一次访问会转到 `/setup`，由你创建管理员用户名与密码（密码至少 8 位）。创建完成后进入概览。
- 本项目**只有浏览器自动执行一种运行方式**，没有演示模式。到「账号」页添加自己的 Rewards 账号，点「连接账号」后按提示在远程桌面 Chromium 中完成登录。
- 数据在 Docker 命名卷 `rewards-console_rewards-data` 中（容器内 `/data`）；**不要用 `docker compose down -v`，除非你确定要清空全部数据**。

常用命令：

```bash
docker compose logs -f --tail=100 rewards-console   # 查看服务端日志
docker compose ps                                   # 查看状态/健康检查
docker compose restart                              # 仅重启
docker compose stop                                 # 停止但保留容器与数据
docker compose start                                # 重新启动已停止的容器
docker compose down                                 # 移除容器，保留命名卷与数据
docker compose up -d --build                        # 更新代码后重新构建并启动
```

> 端口冲突？如果宿主 4310 已被占用（例如之前用 `pnpm start` 启动过本地 Node 服务），先停止占用进程，或修改 `.env` 里的 `REWARDS_HOST_PORT`（见下一节）。不要再把 4310 同时映射给两个服务。

### 可选：用 `.env` 调整部署参数

Compose 会自动读取仓库根目录的 `.env`（已被 `.gitignore` 忽略）。可从示例复制：

```bash
cp .env.example .env
```

Docker 部署实际使用的变量：

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `REWARDS_HOST_IP` | `127.0.0.1` | 宿主映射地址。放在本机反向代理后时保持 `127.0.0.1`；只有确实要直接暴露 HTTP 时才改成 `0.0.0.0`（不推荐） |
| `REWARDS_HOST_PORT` | `4310` | 宿主监听端口；容器内始终是 4310 |
| `REWARDS_NOVNC_HOST_IP` | `127.0.0.1` | noVNC 登录桌面的宿主绑定地址。保持回环最安全；远程主机请用 SSH 隧道，不要轻易改成 `0.0.0.0` |
| `REWARDS_NOVNC_PORT` | `6080` | noVNC 登录桌面的宿主端口；如修改，请同时更新 `LIVE_DESKTOP_URL` |
| `LIVE_DESKTOP_URL` | `http://127.0.0.1:6080/vnc.html?autoconnect=true&resize=scale` | 界面显示与登录提示中使用的远程桌面地址（浏览器视角）。远程主机用 SSH 隧道时默认值即可；若映射到其它域名/端口，改成对应地址 |
| `REWARDS_IMAGE_TAG` | `0.1.0` | 本地构建与 `docker compose` 使用的镜像标签；升级/回滚时可改 |
| `COOKIE_SECURE` | `false` | 通过 HTTPS 访问时设为 `true`，让会话 Cookie 带 `Secure` |
| `LIVE_HEADLESS` | `true` | 任务运行是否使用无头 Chromium；手动登录窗口始终有头并显示在远程桌面里 |
| `LIVE_AUTO_LOGIN` | `true` | 账号保存了密码时，连接是否自动尝试填写邮箱/密码并提交 Microsoft 登录表单；验证码、二次验证或自动填写失败时仍需人工完成。设为 `false` 可关闭自动填写 |
| `LIVE_CHROMIUM_ARGS` | `--no-sandbox --disable-dev-shm-usage --disable-gpu` | 容器内 Chromium 的额外启动参数。容器已是隔离边界且通常无 GPU，因此默认关闭 Chromium 沙箱并禁用 GPU；只有明确知道影响时才修改 |
| `LIVE_DESKTOP_SCREEN` | `1680x1050x24` | Xvfb 虚拟屏幕分辨率 |
| `LIVE_DESKTOP_ENABLED` | `true` | 设为 `false` 可跳过虚拟桌面/noVNC 启动（仅想通过 API/不登录时减少容器进程）；此时无法在容器内打开登录窗口 |

`.env.example` 里的 `PORT`、`HOST`、`DATA_DIR`、`LIVE_HEADLESS` 是**本地 Node 直接运行**时用的；Compose 已在 `compose.yaml` 里固定容器内 `HOST=0.0.0.0`、`PORT=4310`、`DATA_DIR=/data`，不需要改这三个值。

> `LIVE_DESKTOP_URL`、`LIVE_CHROMIUM_ARGS`、`LIVE_DESKTOP_SCREEN` 由 `compose.yaml` 传给容器；`LIVE_CHROMIUM_ARGS` / `LIVE_DESKTOP_SCREEN` 只写在 `.env` 的注释示例里，需要时取消注释即可。

远端服务器示例（代理在宿主上，仅监听回环，宿主机端口仍为 4310）：

```bash
# .env
REWARDS_HOST_IP=127.0.0.1
REWARDS_HOST_PORT=4310
COOKIE_SECURE=true
REWARDS_IMAGE_TAG=0.1.0
```

只给内网/本机直接访问示例（不经过 TLS）：

```bash
REWARDS_HOST_IP=0.0.0.0
REWARDS_HOST_PORT=4310
COOKIE_SECURE=false
```

> 直接监听 `0.0.0.0` 时传输是明文 HTTP，管理员密码与会话会以未加密形式经过网络。除了可信内网临时调试，请一律在前面放 HTTPS 反向代理，并保持 `COOKIE_SECURE=true`。

### 在 Docker 中登录账号（noVNC 远程登录桌面）

1. 启动容器（或升级旧镜像后重启）：

   ```bash
   docker compose up -d --build
   docker compose ps          # 状态应为 Up ... (healthy)
   ```

   容器启动日志应出现 `[虚拟桌面] noVNC 登录桌面已就绪…`（`docker compose logs rewards-console`）。

2. 打开 **http://127.0.0.1:4310**，创建管理员。初始化/登录页卡片顶部可切换 `English` / `中文`；登录后在「设置 → 界面语言」或右上角用户菜单切换界面语言。语言偏好保存在数据库 `app_settings.language`（默认 `zh-CN`），不需要改 `.env` 或重建镜像；切换后新生成的运行日志、摘要、任务说明、会话提示与外发通知使用新语言，历史记录保持生成时的语言。
3. 在「账号」页添加账号，点某个账号的「连接」（或进入账号详情点「连接账号 / 重新登录」）。Chromium 会在容器内的虚拟桌面中启动，同时浏览器会**自动打开远程登录桌面标签页**：本机 Docker 直接访问 **http://127.0.0.1:6080/vnc.html?autoconnect=true&resize=scale**。再次点「连接 / 重新登录」会复用这个已打开的标签页并聚焦，不重复弹窗。
4. 如果浏览器拦截了自动打开的弹窗，页面会提示「浏览器拦截了远程桌面弹窗」，并保留 **打开远程登录桌面** 链接（账号页、账号详情、设置页均有）；允许本站弹窗后再点连接，或直接点该链接。远程服务器请先建立 SSH 隧道，见[下一节](#远程主机如何打开-novnc)。

5. 在远程桌面里看到 Chromium 后完成登录：**保存了密码的账号会自动尝试填写邮箱和密码并提交**；如果出现验证码、二次验证、保持登录提示，或自动填写失败，请在 Chromium 窗口中手动完成。TOTP 密钥暂不自动生成验证码。登录成功后，服务端轮询会从 Rewards 面板读取「可用积分」并把账号自动改为「已连接」、关闭登录窗口；回到控制台账号页/详情页等待状态更新即可。
6. 回到账号详情点「立即运行」或使用计划。当前已适配「会话体检」「每日活动」「必应搜索打卡」（默认 1 次，已完成 1/1 时跳过）、「活动与连续打卡」（补做必应搜索、每日活动；移动应用签到和 Edge 激活需手动）与「日常任务」（搜索、测验、拼图卡片；`0/0` 时跳过）。移动应用签到是 Bing 手机 App 专属，网页「立即签入」只跳转 App 下载页，无法由桌面 Chromium 完成。详细边界与风险见 [README「任务目录」](../README.md#任务目录)。

![Docker 部署中的 noVNC 远程登录桌面：Chromium 已打开 Microsoft Rewards 页面](screenshots/docker-live-desktop.png)

> 实测截图：在独立 Docker 部署中，点「连接账号」后通过 noVNC 看到容器内 Chromium 已打开中文版 Microsoft Rewards 页面；此时点击页面上的「登录」才会进入 Microsoft 登录页。本次验证没有在容器内保存任何真实账号凭证，也没有完成真实账号登录。

**登录窗口的时限与常见情况：**

- 打开登录窗口后，服务端最多等待约 **10 分钟**；超时未完成登录会关闭 Chromium，需要重新点「连接账号」。只要窗口已打开，重复点「连接 / 重新登录」会复用已打开的远程桌面标签页并聚焦，不会重复弹窗；如果浏览器拦截了远程桌面弹窗，允许本站弹出窗口或点页面上的「打开远程登录桌面」链接。
- 若账号登录时出现「在 GitHub 上登录」提示页（Microsoft 账户由 GitHub 凭据支持）：自动登录会自动点击「其他登录方法」→「使用密码」，再填写保存的密码；不会点「使用 GitHub 登录」。若出现通行密钥、验证码、二次验证或页面改版，请在远程桌面中手动完成。
- **计划运行自动重新登录**：cron 自动触发或计划「立即触发」时，若任务在浏览器里发现登录失效且账号保存了密码、`LIVE_AUTO_LOGIN` 未关闭，服务端会关闭当前运行浏览器，在后台重新打开同一 profile，用保存的密码自动走登录流程（同样支持 GitHub 联合登录页），成功并读到 Rewards 面板后重试当前任务；每次计划运行最多 1 次。运行详情日志会记录「检测到登录失效」「自动重新登录成功，正在重试当前任务」等。若需要验证码/二次验证/TOTP、通行密钥、密码错误或约 45 秒内未检测到已登录面板，则转为待人工处理并在合并通知里说明原因；手动「立即运行」与重试不自动重新登录。详见 [README「计划与随机错峰」](../README.md#计划与随机错峰)。
- 登录成功后服务端会自动关闭浏览器（远程桌面会短暂只剩桌面，之后 noVNC 仍可继续打开，用于下一个账号）。每个账号使用独立的 Chromium profile，保存在数据卷 `/data/profiles/<accountId>/`。
- 如果 noVNC 页面空白或连不上：先确认 6080 端口映射/SSH 隧道；再在容器内查看 `/tmp/websockify.log`、`/tmp/x11vnc.log`、`/tmp/xvfb.log`（见[故障排查](#7-故障排查)）。
- 如果 Chromium 页面打不开 Microsoft 登录页：确保容器能出网访问 Microsoft/Bing；公司网络、区域限制或额外验证可能需要你在自己的网络环境中处理。本程序不会绕过验证码、指纹或风控。
- 登录成功但账号状态未更新：确认登录后已进入 `rewards.bing.com` 面板、没有被二次验证/同意条款页面挡住；服务端每约 2 秒通过该账号 profile 请求一次面板积分接口。仍未成功时查看服务端日志并重新连接。
- `noVNC` 没有登录密码，且能看到/操作该 Chromium（其中保存着已登录的 Microsoft 会话）。**不要将 6080 暴露给不可信网络**。

### 远程主机如何打开 noVNC

默认 `REWARDS_NOVNC_HOST_IP=127.0.0.1` 只绑定服务器回环，最安全的访问方式是在你的电脑上建立 SSH 本地端口转发（保持这个命令运行）：

```bash
ssh -L 6080:127.0.0.1:6080 你的用户@你的服务器
```

然后在本机浏览器打开 **http://127.0.0.1:6080/vnc.html?autoconnect=true&resize=scale**（与 `LIVE_DESKTOP_URL` 默认值一致）。控制台的 HTTPS 反代只需代理 4310；noVNC 通过 SSH 隧道即可，不需要也不建议暴露到公网。

如确实需要局域网/VPN 直接访问：在受信网络内将 `REWARDS_NOVNC_HOST_IP` 设置为宿主机内网地址（不要用公网地址），并配合防火墙、VPN 或带认证的反向代理；同时把 `LIVE_DESKTOP_URL` 改成用户浏览器能访问到的地址。任何能打开 noVNC 的人都拥有已登录 Chromium 的交互能力，请把 noVNC 等同于“远程控制台/浏览器会话”来保护。

## 3. 数据、持久化与日常运维

Compose 使用命名卷保存所有运行时数据：

| 路径（容器内） | 内容 |
| --- | --- |
| `/data/rewards.db` | SQLite 数据库（账号、任务配置、运行、日志、积分、计划、通知配置、管理员与会话） |
| `/data/rewards.db-wal`、`/data/rewards.db-shm` | SQLite WAL 文件；正常关闭后可能被合并/移除 |
| `/data/master.key` | AES-256-GCM 主密钥（首次启动生成，权限 0600）；丢失后已保存的账号密码、TOTP 与通知配置无法解密 |
| `/data/profiles/` | 登录后生成的 Chromium 用户数据目录（每个账号独立，含 Cookie/会话等敏感信息）；Docker 中通过 noVNC 登录后也会写入这里 |

- **重建/升级容器不丢数据**：`docker compose down`、`docker compose up -d --build` 都保留命名卷。
- **`docker compose down -v` 会删除命名卷**：所有数据与 `master.key` 一起消失，不可恢复。不要把它当作普通重启命令。
- 不要手工删除 `master.key` 或只备份 `rewards.db`：备份/迁移必须把整个数据目录一起带走。
- 备份现在也包含 `/data/profiles/` 中已登录账号的浏览器会话文件；请像保护密码一样保护备份，不要提交或公开分享。

### 备份（已验证）

以下命令在**停止服务**后对整个 `/data` 打包，输出到宿主当前目录的 `backups/`。`backups/`、`*.tgz` 已同时加入 `.gitignore` 与 `.dockerignore`，但**仍建议不要把含 `master.key` 的备份留在仓库目录或提交到任何地方**；生产环境请复制到仓库外受控位置。

```bash
mkdir -p backups
docker compose stop

docker run --rm --user node \
  -v rewards-console_rewards-data:/data:ro \
  rewards-console:0.1.0 \
  tar czf - -C /data . > "backups/rewards-data-$(date +%Y%m%d-%H%M%S).tgz"

docker compose start
```

- 使用应用镜像自带的 `node` 用户读取卷，不依赖额外工具镜像或宿主用户 UID；`tar` 以流式写到宿主文件，备份文件归当前宿主用户所有。
- 已停止服务后再打包，避免 SQLite 正在写入时出现不一致快照。备份完成后记得 `docker compose start` 恢复服务。
- 校验备份可读：
  ```bash
  tar tzf backups/rewards-data-*.tgz | head
  # 应能看到 ./rewards.db、./master.key 等
  ```
- 如果你改过 `REWARDS_IMAGE_TAG`，请把上面的镜像名替换为 `rewards-console:<你的标签>`；默认标签是 `0.1.0`。如改了 Compose 项目名（`docker compose -p ...`），卷名也会变化，请用 `docker volume ls` 确认实际卷名。

### 恢复（已验证）

> **警告**：恢复会替换当前整个数据目录（包括管理员、密钥、账号与历史）。先确认备份文件完整，并保留一份当前数据作为回退。下面第 2 行 `docker volume rm` 是破坏性操作，仅在确认卷名与备份无误后执行。

```bash
docker compose down
docker volume rm rewards-console_rewards-data

# 从备份重建卷内容；<备份文件> 替换为实际路径
docker run --rm -i --user node \
  -v rewards-console_rewards-data:/data \
  rewards-console:0.1.0 \
  tar xzf - -C /data < backups/rewards-data-20261221-000000.tgz

docker compose up -d
```

恢复后 `docker compose ps` 应为 healthy；用备份里的管理员账号与密码登录即可看到原来的账号、设置与历史。

> 手工用 `docker run` 重建的卷不带 Compose 标签；随后执行 `docker compose up -d` 时可能看到一条 `volume ... already exists but was not created by Docker Compose` 的警告。只要卷名一致，Compose 仍会挂载并使用它，服务可正常启动；如介意该警告，可忽略，不影响数据。

### 迁移到另一台 Docker 主机

1. 在旧主机按上面的「备份」得到 `rewards-data-*.tgz`（其中包含 `master.key`，请通过安全通道传输，不要放进镜像或 Git）。
2. 在新主机准备相同（或兼容）架构的镜像与 `compose.yaml`：
   - 能联网构建：复制仓库到新主机，执行 `docker compose up -d --build`（或先 `docker compose build`），然后按「恢复」导入备份；或
   - `docker compose up -d --build` 会先建一个空库，这没关系；停止后按恢复步骤替换数据即可。
3. 在新主机执行上面的恢复命令，再用旧管理员登录。只需迁移数据卷；本应用没有其它外部状态（无 Redis、无消息队列）。

### 无外网/离线主机（可选）

如果目标 Docker 主机访问 Docker Hub 或 Debian 源不方便，可以在**同架构**的构建机上构建并导出镜像：

```bash
# 构建机（架构与目标主机一致，例如同为 linux/amd64）
docker build -t rewards-console:0.1.0 .
docker save rewards-console:0.1.0 | gzip > rewards-console-0.1.0.tar.gz

# 把 rewards-console-0.1.0.tar.gz 与仓库中的 compose.yaml、Dockerfile 一起传到目标主机
gunzip -c rewards-console-0.1.0.tar.gz | docker load
docker compose up -d --no-build
```

- `--no-build` 让 Compose 直接使用已导入的 `rewards-console:0.1.0`；如果设置了自定义 `REWARDS_IMAGE_TAG`，`docker tag` 或导出时使用同名标签。
- 跨架构（例如在 Apple Silicon 上为 `linux/amd64` 服务器构建）需要 Buildx/QEMU 或 `docker buildx build --platform linux/amd64 ...`；本仓库未在本机实际验证跨架构构建，建议优先在目标架构主机上构建，或使用目标架构的 CI Runner。

## 4. 升级与回滚

1. 先按[备份](#备份已验证)保存一份数据（含 `master.key`）。
2. 更新仓库文件后重新构建并重建容器（仍使用同一个数据卷）：

   ```bash
   docker compose up -d --build
   docker compose ps
   docker compose logs --tail=100 rewards-console
   ```

3. 浏览器刷新页面；如遇静态资源缓存，硬刷新一次。
4. 回滚：切回上一版本代码，用同一个或旧标签重新构建启动。v1 的数据库结构由内置迁移管理；如果新版本迁移过 schema，仅回滚镜像可能不兼容，需要连同升级前备份一起恢复。

> 构建阶段已包含前端 `pnpm build`；普通更新不需要也不应该在容器里手工跑 build。

## 5. 环境变量速查（Docker）

- 修改 `.env` 后执行 `docker compose up -d` 让环境变化生效（映射端口/环境变量变更会重建容器；命名卷保留）。
- `COOKIE_SECURE=true` 时如果通过 `http://` 访问，浏览器不会保存/发送会话 Cookie，表现为登录后仍停在登录页。请通过 HTTPS 访问，或仅在本地 HTTP 调试时设回 `false`。
- 不要把通知密钥、真实账号密码写进 Compose 或 `.env`：账号凭证与通知配置在管理台里录入，由服务端用 `/data/master.key` 加密保存。
- 登录与校验在 noVNC 远程桌面里的 Chromium 中完成；`LIVE_DESKTOP_URL` 决定界面显示的链接。修改 `REWARDS_NOVNC_PORT` 或对外地址时，请同步更新 `LIVE_DESKTOP_URL`，否则页面上的「打开远程登录桌面」会指向旧地址。
- 容器里的 Chromium 以 `--no-sandbox --disable-dev-shm-usage --disable-gpu` 启动（容器本身提供隔离，容器内通常无 GPU）。如你显式覆盖 `LIVE_CHROMIUM_ARGS`，请保留 `--no-sandbox`（在多数 Docker 主机上非 root 也需要它），并保留 `--disable-dev-shm-usage` 或保证 `shm_size` 充足。
- `LIVE_DESKTOP_ENABLED=false` 适合不打算在容器内登录的部署；关掉后 noVNC 不会启动，点「连接」会报无法启动 Chromium。
- 登录成功与否由 Microsoft 登录/验证流程决定；本程序不绕过验证码、指纹或风控。

## 6. 反向代理与 HTTPS

默认 Compose 只发布到宿主 `127.0.0.1:4310`。在不改动监听地址的前提下，用宿主上的 Nginx/Caddy 等终止 TLS，再反代到 `127.0.0.1:4310`，并设置 `COOKIE_SECURE=true`。

**关键点（应用自身的安全校验会检查）**

- 应用对写请求校验 `Origin` 与 `Host` 是否一致，因此反向代理必须**保留浏览器看到的 Host**（含非标准端口）。Nginx 用 `proxy_set_header Host $http_host;`；Caddy 的 `reverse_proxy` 默认保留。
- 运行详情页的实时日志走 **SSE**（`/api/runs/:id/stream`），代理需要关闭响应缓冲并放宽读超时，否则日志会延迟或断开。
- 建议只让代理访问容器端口，不要把 4310 直接暴露给公网。

**Nginx 示例**（仅作参考模板，请按自己的证书与域名调整）：

```nginx
server {
    listen 443 ssl http2;
    server_name rewards.example.com;

    # ssl_certificate     /etc/letsencrypt/live/rewards.example.com/fullchain.pem;
    # ssl_certificate_key /etc/letsencrypt/live/rewards.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:4310;
        proxy_http_version 1.1;

        # 保留浏览器访问的 Host（含端口）；否则写请求会因 Origin/Host 不一致被拒。
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # SSE 实时日志：关闭缓冲，延长读超时。
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 1h;
    }
}

server {
    listen 80;
    server_name rewards.example.com;
    return 301 https://$host$request_uri;
}
```

对应 `.env`：

```dotenv
REWARDS_HOST_IP=127.0.0.1
REWARDS_HOST_PORT=4310
COOKIE_SECURE=true
```

**Caddy 示例**：

```caddyfile
rewards.example.com {
    reverse_proxy 127.0.0.1:4310
}
```

Caddy 会自动申请证书并保留 Host；如在 Caddy 前还有别的代理，请确认 Host 不被改写。

> 反代与 HTTPS 配置在不同环境差异较大，本仓库的 E2E 验证是直接访问容器映射端口；上面的 Nginx/Caddy 示例未在本机做端到端验证，上线前请自行用 HTTPS 实测登录、写操作与 SSE 日志。如果登录后 Cookie 不生效，先检查 `COOKIE_SECURE` 与实际协议、以及反代是否改写 Host。

**noVNC（6080）不要直接暴露到公网。** 推荐用上面的 SSH 隧道（或 VPN）访问远程登录桌面。如果确有需要把 noVNC 放到 HTTPS 反向代理后，请同时做到：为它设置独立的访问认证（例如 VPN、mTLS 或代理层认证；noVNC 本身没有登录密码）、仅允许 WebSocket 升级（`Upgrade` / `Connection` 头与 HTTP/1.1）并设置足够长的代理超时、限制来源 IP，然后把 `LIVE_DESKTOP_URL` 改成对应的 HTTPS 地址。本仓库未对这类 noVNC 反代配置做端到端验证；拿不准时用 SSH 隧道。

## 7. 故障排查

| 现象 | 排查与处理 |
| --- | --- |
| `docker compose up` 报端口被占用 | 停止占用 `4310` 或 `6080` 的进程（例如之前本地 `pnpm start` 或旧容器），或修改 `.env` 的 `REWARDS_HOST_PORT` / `REWARDS_NOVNC_PORT`（后者同时更新 `LIVE_DESKTOP_URL`）后重新 `docker compose up -d` |
| 状态一直是 `starting` / `unhealthy` | `docker compose logs --tail=200 rewards-console`；确认容器内 `/data` 可写、健康检查可访问 `127.0.0.1:4310/api/health`。首次启动通常数秒内通过（`start_period` 20 秒） |
| 构建卡在下载/apt/502/超时或磁盘不足 | 构建阶段需要网络下载 Chromium、系统库与 noVNC 组件，镜像约 2.9GB（本机实测）、首次构建较久。Dockerfile 对 `apt-get`、Playwright 依赖/浏览器下载都做了 3 次重试；请预留足够磁盘与时间。若仍失败，确认代理/镜像源/CDN 可达，或在网络更好的同架构机器构建后按[离线方式](#无外网离线主机可选)导入镜像 |
| 点「连接」报 `Executable doesn't exist at /home/node/.cache/ms-playwright/...` | 正在运行不含 Chromium 的旧镜像，或镜像构建时浏览器下载失败/被截断。重新执行 `docker compose up -d --build`；确认构建日志中 `playwright install chromium` 成功，且 `docker compose ps` 使用的镜像与刚构建的一致。新镜像不需要手动执行 `playwright install` |
| 点「连接」报 `Missing X server`、`DISPLAY` 或 noVNC 打不开 | 检查 `docker compose logs --tail=100 rewards-console` 是否有 `[虚拟桌面]` 日志与报错。确认 `LIVE_DESKTOP_ENABLED` 没被设为 `false`、没有设置错误的 `DISPLAY`/`LIVE_CHROMIUM_ARGS`。在容器内查看日志：`docker compose exec rewards-console sh -c 'cat /tmp/xvfb.log /tmp/x11vnc.log /tmp/websockify.log'`（容器重启后这些日志会重置） |
| 能打开 noVNC 但画面空白/一直转圈 | 先看 noVNC 是否已自动连接（若显示连接栏，点连接图标）；若连接失败，确认 `curl -I http://127.0.0.1:6080/vnc.html` 返回 200、查看 `/tmp/websockify.log` 与 `/tmp/x11vnc.log`。远程主机请确认 SSH 隧道保持运行。Chromium 未启动前看到空桌面是正常的；点「连接账号」后才会出现浏览器 |
| 点了「连接账号」后 noVNC 里没有 Chromium 窗口 | 查看容器日志里的 Chromium 启动错误。确认 `LIVE_CHROMIUM_ARGS` 保留 `--no-sandbox`、容器 `shm_size` 为 512MB。仍在运行的旧登录 watcher 可能占用同一账号；等约 10 分钟超时或重启容器后再试 |
| 点「连接」后没有自动打开远程桌面标签页 | 浏览器拦截了弹窗（地址栏通常会出现已拦截图标）；允许本站弹出窗口后再点连接，或直接点页面上的「打开远程登录桌面」链接。已打开的远程桌面标签页会被复用，不需要重复打开 |
| 在远程桌面登录成功，但控制台一直是「待登录」 | 先确认运行的是最新镜像（`docker compose up -d --build`）。旧版通过已失效的 `/api/getuserinfo` 读积分，会一直显示待登录；新版从面板的「可用积分」DOM 读取。登录必须真正回到 `rewards.bing.com` 面板（不是停在登录/验证/条款页）；确认容器能出网访问 Microsoft；等待约 2–5 秒轮询；查看服务端日志 `[浏览器] 账号 … 登录成功`（`docker compose logs --tail=100 rewards-console`）。仍未连接可重新点「连接账号」 |
| 账号已经填了密码，为什么还要我输入？ | 若使用的是最新镜像，点「连接账号」后会自动尝试填写并提交；仍提示手动通常是因为出现验证码/二次验证/风控、账号邮箱或密码有误，或 Microsoft 登录页改版导致自动填写未完成（日志里会有 `[浏览器] 自动登录 …` 提示）。也可以设 `LIVE_AUTO_LOGIN=false` 关闭自动尝试，完全手动登录。保存的密码只用于这个自动填写流程，不会在界面或 API 中回显 |
| noVNC 显示登录已过期/需要验证 | 重新在远程桌面中手动登录；`needs_human` 是预期状态，需要你本人处理。程序不会绕过验证；若始终受限，按 README 说明停止使用 |
| 打开页面是旧版本/静态资源 404 | 重新执行 `docker compose up -d --build`，然后硬刷新浏览器；确认 `docker compose ps` 运行的镜像标签与构建的一致 |
| 登录后仍跳回登录页 | 确认访问协议。设置了 `COOKIE_SECURE=true` 却用 `http://` 访问时 Cookie 不会生效；本地 HTTP 调试改为 `false`；HTTPS 反代确认 Host 保留且没有剥离 Cookie |
| 写操作返回 403 `BAD_ORIGIN` | 反向代理改写了 Host。Nginx 设置 `proxy_set_header Host $http_host;`；确认访问域名与 `Origin` 一致 |
| 运行日志不实时刷新/频繁重连 | 反代缓冲了 SSE。关闭 `proxy_buffering`、禁用缓存并延长 `proxy_read_timeout`；查看运行详情右上角的连接状态 |
| 备份恢复后进不去 / 账号为空 | 确认恢复进的是 `rewards-console_rewards-data` 卷、备份包含 `master.key` 与 `rewards.db`；确认没有启动两个容器同时挂载同一卷 |
| 想彻底重置浏览器会话 | 在账号页断开账号后删除账号，会清理该账号的 profile；或停止服务后按备份流程处理卷。不要只删 `rewards.db` 而保留 `master.key` 等不匹配数据 |

健康检查、日志与数据目录检查命令：

```bash
docker compose ps
docker compose logs --tail=100 rewards-console
docker volume inspect rewards-console_rewards-data --format '{{.Mountpoint}}'
docker run --rm --user node -v rewards-console_rewards-data:/data:ro rewards-console:0.1.0 ls -la /data
```

> 最后一条会以应用镜像内的 `node` 用户列出数据卷；它不会启动服务，也不会修改数据。

## 8. 安全提示

- 这是**单管理员**应用，没有多租户/RBAC、邮件找回密码或内置 TLS。请把它放在可信网络或 HTTPS 反向代理之后，并限制访问来源。
- 默认只监听宿主回环 `127.0.0.1`；不要把 4310 直接映射到公网。若必须改 `REWARDS_HOST_IP=0.0.0.0`，请自行用防火墙限制来源并接受明文 HTTP 的风险。
- **noVNC 是未加密码的远程浏览器控制台**：默认只映射到 `127.0.0.1:6080`，请保持默认并用 SSH 隧道/VPN 访问。不要将 6080 直接映射到公网或不可信局域网；任何能连接它的人都可以看到并操作 Chromium 中的 Microsoft 登录会话。通过 `LIVE_DESKTOP_URL` 暴露给页面的地址也应只在你信任的网络内可访问。
- **容器内 Chromium 以 `--no-sandbox` 运行**：这是为了让 Playwright Chromium 在 Docker 中可靠工作（容器自身是隔离边界），但意味着不应在容器里访问不可信网页、不应把 Docker socket、宿主敏感目录或额外特权挂载进容器。不要以 `--privileged` 运行本容器。普通用户运行 Playwright 登录 Microsoft 时，浏览器的进程内沙箱不可用，风险由容器隔离承担；请自行评估是否接受。
- `/data/profiles/` 包含已登录 Microsoft 账号的浏览器 Cookie/存储；它们与 `/data/master.key` 一样敏感，会进入备份卷。不要在不再需要时把带登录态的备份或卷随意外传；删除账号会清理对应 profile（`docker compose stop` 后手工删除卷则按清空全部数据处理）。
- 容器以非 root 的 `node` 用户运行，根文件系统可写（应用需要写 `/data`）；建议保持 Docker 与宿主机及时更新。
- `/data/master.key` 与数据备份包含解密凭证的钥匙：不要放进 Git、镜像、聊天记录或公开网盘。`backups/` 已从构建上下文和 Git 中忽略，但请自行妥善保管。
- 管理台默认口令由首次启动时创建；请使用强密码，并在设置页定期更换。登录连续失败 5 次会冷却 60 秒。

## 9. 已验证记录

以下验证在 2026-12-21 至 2026-12-22 于本机 macOS Docker Desktop（Docker 29.4.3、Compose v5.1.3、`linux/arm64`）完成；功能测试使用独立 Compose 项目，最终实例使用默认项目 `rewards-console`。**说明：2026-12-22 live-only 改版之前的历史条目中出现的演示模式、演示数据与模式切换均已删除，仅作记录；最新验证见本节末尾。**

- **构建与启动**：`docker compose up -d --build` / `docker compose build` 成功；镜像从初版 4.13GB 优化为 **2.88GB**（改为以 `node` 用户直接安装浏览器、去掉重复 `chown` 层；使用已有 `fonts-wqy-zenhei` 渲染中文），容器通过 `HEALTHCHECK` 达到 `healthy`，启动日志出现 `[虚拟桌面]` 与 `[rewards-console]` 中文提示。
- **演示流程与数据生命周期（首轮镜像）**：容器内浏览器完成首次 `/setup` → 空态 → 载入演示数据（3 账号、4 张指标卡、下次计划）→ 账号详情连接「小满」→ 立即运行 → SSE 实时日志、4 个步骤成功（`succeeded`、+210 积分、无 console error）。`docker compose down` 后重新 `up -d`：管理员会话仍有效、新浏览器可用原密码登录，账号/运行/积分仍在。按本文档的 `stop` → 流式 `tar` 备份 → `down` → 删除测试卷 → 流式恢复 → `up -d` 后，管理员与演示数据、运行记录恢复成功。
- **真实模式远程桌面（最终镜像，独立项目 4402/6082）**：切换到真实模式后，设置页、账号页与账号详情均显示「打开远程登录桌面」链接（`/api/settings` 的 `liveDesktopUrl` 为 `http://127.0.0.1:6082/vnc.html?autoconnect=true&resize=scale`）；点击「连接账号」返回 200，提示包含 noVNC 地址，容器中出现 `Xvfb`、`openbox`、`x11vnc`、`websockify` 与 Chromium 进程。打开 noVNC 后自动连接并显示 1680×1050 远程桌面，Chromium 已加载中文版 Microsoft Rewards 页面（截图见上文）；在 noVNC 画布上点击「登录」后，远程 Chromium 跳转到 `login.live.com` 的 Microsoft OAuth 登录页。**该登录页在本次环境中显示「请稍后重试 / 目前无法使你登录，请稍后重试。」，因此没有完成真实账号登录，也没有验证真实搜索或积分到账。**
- **登录检测与保存密码自动登录修复（2026-12-22）**：现场账号已在 noVNC 中的 Rewards 面板登录（页面显示「可用积分」与数值）但控制台仍是「待登录」。诊断确认：新版面板为 Next.js 服务端渲染，旧 `/api/getuserinfo` 会重定向到登录页，旧 watcher 永远读不到积分；且旧实现只在 `startLogin` 打开窗口，不使用已保存密码。修复：`parseAvailablePointsFromText` 从面板 DOM 解析「可用积分 / Available points」，`watchLogin` 与 `session.check` 改用它，登录成功时同步账号积分；保存密码的账号会尝试自动填写邮箱/密码并提交（`LIVE_AUTO_LOGIN`，默认开启），遇到验证码/二次验证/超时回退到手动。验证：将已登录 profile 复制到独立 Docker 项目后点「连接账号」，约 3 秒内账号从 `unlinked` 变为 `connected`、积分同步为面板值、窗口自动关闭；假账号验证自动登录能点击登录入口、填写邮箱并等待密码页，20 秒超时后保留窗口并提示手动完成（未用真实账号密码做自动提交测试）。`pnpm test` 8 个文件 / 26 项通过；镜像已重新构建，默认容器已重启（旧登录窗口随之关闭，登录态保存在 profile 中）。
- **新版 Rewards 任务适配（2026-12-22）**：用户截图显示当前 Rewards 通过「每日活动」的 +10 卡片（3 个/天）和「活动」中的必应搜索 1/1、每日活动 3/3、移动应用签到 0/1 等进度赚取积分，旧的「每日签到」「活动与奖励」与 30 次搜索已过时。已把 `rewards.daily` 改为每日活动（点击未完成卡片，兼容搜索与测验链接）；`rewards.search` 默认 1 次并改用面板「立即搜索」入口，面板显示「搜索 1/1」时跳过，旧 30/20 默认配置自动迁移为 1；`rewards.activities` 改为「活动与连续打卡」：读取进度、补做网页可完成的必应搜索与每日活动，移动应用签到、Edge 激活列为手动。真实账号验证：账号 A 每日活动 1/3→3/3（+20），账号 B 0/3→3/3（+30，含一个测验卡片）；账号 B 经「立即搜索」完成 1 次搜索后进度 0/1→1/1（Rewards 进度有延迟，首次运行可能先返回 `partial`，稍后重跑会识别为已完成并跳过）。独立 Docker 项目用两份真实 profile 连接并运行：4 项全部 `success`（已完成项跳过），积分同步为 25015 / 182。`pnpm test` 8 个文件 / 28 项、`pnpm build`、`pnpm e2e`（约 29 秒）通过；文档截图已更新；默认容器已用新镜像重启。
- **日常任务适配与移动应用签到说明（2026-12-22 稍晚）**：新增第五个任务 `rewards.dailyTasks`「日常任务」，默认启用；应用启动时自动为已有账号补齐缺失的任务行。真实模式读取「日常任务 n/40」并点击未完成的搜索、测验、拼图卡片：搜索卡片打开即完成；必应首页小测验自动依次选择选项、点「下一个」/「查看结果」；拼图卡片打开拼图页等待加载即可计入（实测无需拖拽）。验证：账号 A 日常任务 15/40→40/40（搜索 +15、测验 +5、拼图 +5），账号 B 当日 0/0 正确跳过。移动应用签到确认是 Bing 手机 App 专属：面板「立即签入」的链接是 `https://bingapp.microsoft.com/bing?adjust=…` 的 App 下载页，没有网页签到入口，因此桌面 Chromium 无法自动完成，结果中已明确提示。`pnpm test` 8 个文件 / 29 项、`pnpm build`、`pnpm e2e`（约 30.8 秒）通过；截图已更新。
- **演示模式移除与通知渠道扩展（2026-12-22，live-only）**：彻底移除演示执行器、演示种子、`mode` 设置、`/api/demo/seed`、前端模式切换/横幅与相关测试；服务端运行器始终为 Playwright Chromium（测试通过注入 `FakeLiveRuntime` 覆盖 RunManager/调度/通知）。通知由 4 种扩展为 14 种：Server酱、PushPlus、企业微信机器人、钉钉机器人（可选加签）、飞书机器人（可选签名）、Bark、ntfy、Gotify、PushDeer、Telegram、Discord、Slack、邮件（SMTP，nodemailer）与 Webhook；可选字段、URL/邮箱/端口校验与各渠道请求格式均有测试。`pnpm typecheck`、`pnpm test`（8 文件 / 31 项）、`pnpm build`、`pnpm e2e`（live-only，约 20 秒，console error 0、5xx 0）通过；README、SPEC、DOCKER 与截图更新。
- **Docker live-only 重启验证（2026-12-22 最终）**：重建镜像并重启默认容器 `rewards-console-rewards-console-1`，状态 `healthy`，控制台与 noVNC 均返回 200。命名卷 `rewards-console_rewards-data` 保留：2 个真实账号仍为 `connected`（积分 25076 / 182），6 条历史运行保留；旧版遗留的 `app_settings.mode=live` 键在启动时清理；`/api/demo/seed` 未登录返回 401（认证后 404），前端 bundle 不再包含「演示模式」「载入演示数据」；服务端日志为「浏览器自动执行已启用：Playwright Chromium（实验性功能）」。
- **连接时自动打开远程桌面（2026-12-23）**：账号页「连接」与账号详情「连接账号 / 重新登录」在点击事件内同步预留 `rewards-console-remote-desktop` 标签页，连接成功后跳转 `LIVE_DESKTOP_URL`；同名远程桌面已打开时只聚焦不刷新；接口失败关闭 `about:blank` 占位页；弹窗被拦截时用 info Toast 提示使用页面上的「打开远程登录桌面」链接。`pnpm typecheck`、`pnpm test`（8 文件 / 31 项）、`pnpm build`、`pnpm e2e`（约 22 秒，新增假 noVNC 页面并断言自动打开、重新登录复用同一标签页）通过；截图更新。Docker 镜像重建并重启后 `healthy`，保留 `rewards-console_rewards-data` 卷（2 个真实账号仍 `connected`，6 条历史运行），控制台与 noVNC 均返回 200。
- **GitHub 联合登录改用密码 + 随机错峰计划 + 批次合并通知（2026-12-23）**：`advanceLoginToPasswordEntry` 自动识别「在 GitHub 上登录」并点击「其他登录方法」→「使用密码」；真实页面探测（容器内独立 profile、账号 `1931920948@qq.com`）成功到达「输入你的密码」页，探测未提交真实密码。计划增加 `randomWindowMinutes`（默认 30，0–180）与确定性账号级随机偏移；到期前预览各账号秒级时间，到期后持久化 pending 并每 500ms 错峰入队；修改/停用/删除计划取消 pending，重启继续。`run_batches` + `scheduled_account_runs` + `runs.batch_id` 让计划触发、计划立即触发与多账号立即运行等待整批结束后只发一条合并通知。DB schema 自动迁移 1→2（先在真实库副本验证，再备份原库后升级；真实库 2 个账号仍 `connected`、6 条运行保留）。`pnpm typecheck`、`pnpm test`（9 文件 / 42 项）、`pnpm build`、`pnpm e2e`（约 30 秒，账号=2、运行=7，含错峰预览/编辑、计划与手动批次各只发 1 条通知）通过；README、SPEC、DOCKER、截图更新。默认容器已重建并重启，`healthy`，控制台/noVNC 均 200。
- **中英双语国际化（2026-12-24）**：新增 `APP_LANGUAGES` / `SettingsDto.language`；服务端 `i18n.ts`（全局语言、`serverT`/`serverTn`、共享校验文案映射）本地化任务目录、运行日志/摘要/错误、账号会话提示、计划跳过/取消原因、14 渠道通知与测试通知、认证/API 错误；Web 端新增 `I18nProvider`/`useI18n`/`useLanguageSwitcher` 与 `en-common/en-components/en-pages.ts` 词典（719 条生效词条），全部页面/对话框/空态/错误、状态与渠道标签、cron/日期/数字格式英文化；登录页与设置页/用户菜单可切换，`localStorage` + `app_settings.language` 持久化并同步；登录失败英文错误由客户端错误码映射；历史记录不翻译。`pnpm typecheck`、`pnpm test`（**10 文件 / 50 项**，新增 8 项服务端英文测试；原 42 项中文断言不变）、`pnpm i18n:check`（665 次字面量 `t()` / 719 条生效词条，缺失 0、占位符错误 0）、`pnpm build`、`pnpm e2e`（约 36 秒，账号=2、运行=8；新增英文空状态 8 页无中文残留、英文登录/登录错误/运行/Webhook 通知/运行详情、切回中文）通过；中文与英文截图已更新。默认容器重建并重启后 `healthy`，保留命名卷 `rewards-console_rewards-data`（2 个真实账号仍 `connected`，积分 25076 / 182，6 条历史运行，schema v2 不变；未设置 language 时默认 `zh-CN`），控制台与 noVNC 均返回 200。
- **计划运行自动重新登录（2026-12-25）**：`LiveRuntime` 新增 `canAutoRelogin` / `relogin`；`PlaywrightLiveRuntime.relogin` 复用 `attemptAutoLogin` + GitHub 联合登录处理，在独立无头 profile 中提交保存密码并轮询已登录的 Rewards 面板；新增验证码/二次验证/通行密钥与账号密码错误识别（`detectSignInChallenge` / `detectSignInError`），约 45 秒轮询超时后失败；成功写入 `connected` 与积分，失败返回 `disabled/no_password/login_window_open/browser_error/sign_in_failed/challenge/timeout/aborted`。`RunManager` 仅对 `trigger='schedule'`：① 运行前账号为 `needs_human/expired` 且满足条件先自动重登；② 任务 `needs_human/login` 时关闭当前会话→自动重登→重开会话并重试当前任务，每次运行最多 1 次；失败转 `needs_human` 并写入日志/批次通知。`ScheduleService` 的可执行目标/预览/到期扫描把「已连接」或「可自动重登的 `needs_human`/`expired`」纳入（`unlinked`/无密码/`LIVE_AUTO_LOGIN=false` 仍跳过）；手动运行/重试不自动重登。`FakeLiveRuntime` 增加可控掉登录/重登结果测试能力；仅 `scripts/e2e-server.mts` 注册需登录的 `/api/__e2e/scheduled-relogin` 测试接口。`pnpm typecheck`、`pnpm test`（**11 文件 / 60 项**：新增 `scheduled-relogin.test.ts` 7 项 + `live-runtime.test.ts` 3 项）、`pnpm i18n:check`（665/719 不变，0 缺失/0 不一致）、`pnpm build`、`pnpm e2e`（约 36–38 秒，账号=2、运行=8；计划流程中模拟小满掉登录→自动重登→会话体检重试成功→已完成搜索仍跳过→单条合并通知；截图 `14-auto-relogin-run.png`；console error 0、5xx 0）通过；中文/英文截图与 README/SPEC/PLAN 更新。Docker 镜像已重建并启动默认容器，`healthy`；命名卷 `rewards-console_rewards-data` 保留 2 个真实账号（均 `connected`、均有保存密码、未保存 TOTP；积分 25076 / 182）与 6 条历史运行，schema v2 不变，无新环境变量；控制台与 noVNC 均返回 200；线上前端 bundle 含自动重新登录设置说明，生产入口未注册 E2E 测试接口。容器重建关闭了当时未完成的登录窗口，需要时重新点「重新登录」即可。
- **无头 Chromium 与生命周期**：在容器内以 `node` 用户用持久化 profile 启动 Headless Chromium 161.0.8219.4 并渲染测试页成功（`HEADLESS_OK`）；`docker compose stop` 收到 SIGTERM 后约 1 秒内优雅退出，`docker compose start` 后重新 `healthy`。登录 watcher 打开窗口约 10 分钟后超时关闭，重启容器会结束未完成的登录窗口。
- **最终状态**：独立测试项目/卷已清理；默认项目 `rewards-console` 已用最新镜像在 **127.0.0.1:4310**（控制台）与 **127.0.0.1:6080**（noVNC）运行且 `healthy`，`noVNC` 返回 200。现有命名卷 `rewards-console_rewards-data` 保留，当前 `setupRequired:false`、浏览器自动执行，含 2 个账号与 profile；两个账号均已连接，登录与自动填写已验证；每日活动均为 3/3、必应搜索均为 1/1；账号 A 日常任务 40/40，账号 B 日常任务 0/0；积分随下一轮运行同步到面板最新值。
- **未验证 / 需手动**：移动应用签到（Bing 手机 App 专属，网页无签到入口）、Edge 激活（需在 Edge 中激活）；GitHub 联合登录页之后的真实密码提交（只验证到密码输入框）；计划运行自动重新登录的真实凭据完整登录（复用已验证到密码页的表单流程；掉登录/重登/重试/失败回退/资格判定由 `FakeLiveRuntime` 集成测试 + E2E 验证；未用真实密码在真实 Rewards 页面完成一次完整自动重登，避免重复提交真实凭据/触发风控；验证码、二次验证/TOTP、通行密钥仍需手动）；随机错峰在真实 Rewards 账号上的多日定时触发（用可控基准时间与短窗口验证）；国际化仅提供简体中文与 English、用 `FakeLiveRuntime` 与英文模式服务端测试覆盖（未在真实 Rewards 账号跑英文生成；服务端控制台日志仍为中文；历史记录不翻译；繁中/日文等仅作账号浏览器语言）；Server酱、PushPlus、企业微信、钉钉、飞书、Bark、ntfy、Gotify、PushDeer、Telegram、Discord、Slack、SMTP 等外部通知渠道的真实投递（自动化测试覆盖请求构造、字段校验、SMTP 调用与本地 Webhook）；HTTPS 与 noVNC 反向代理；非 `linux/arm64` 架构构建、跨架构构建。自动化测试见 README「测试与验证」。

## 10. 相关文件

- [`compose.yaml`](../compose.yaml) — Compose 服务、端口映射、健康检查（继承自镜像）、日志轮转与命名卷
- [`Dockerfile`](../Dockerfile) — 多阶段构建：Node 24 构建 → 内置 Chromium/Xvfb/noVNC 的非 root 运行镜像
- [`docker/entrypoint.sh`](../docker/entrypoint.sh) — 容器入口：启动 Xvfb、openbox、x11vnc、websockify（noVNC），再启动应用
- [`.env.example`](../.env.example) — 含 Docker 变量的示例环境文件
- [`README.md`](../README.md) — 项目总览、本地 Node 启动、浏览器执行限制、测试与 API
- [`docs/SPEC.md`](SPEC.md) — 设计规格与实现对照
