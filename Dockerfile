# syntax=docker/dockerfile:1

# Rewards Console — 自托管的 Node 24 单服务镜像。
# 镜像同时包含 Playwright Chromium、Xvfb 虚拟显示与 noVNC 远程桌面：
# 演示模式可直接使用；真实模式的任务在 Chromium 中运行，手动登录则在
# 浏览器打开的远程桌面（noVNC）里完成，无需宿主机具备图形界面。

FROM node:24-bookworm-slim AS builder

RUN for attempt in 1 2 3; do \
      apt-get update \
        && apt-get install -y --no-install-recommends ca-certificates python3 make g++ \
        && break; \
      if [ "$attempt" = 3 ]; then exit 1; fi; \
      sleep 5; \
    done; \
    rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@12.30.1

WORKDIR /app
ENV CI=true

# 在复制应用源码之前，先严格按 lockfile 安装依赖，以充分利用 Docker 层缓存。
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build


FROM node:24-bookworm-slim AS runner

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4310 \
    DATA_DIR=/data \
    DISPLAY=:99 \
    PLAYWRIGHT_BROWSERS_PATH=/home/node/.cache/ms-playwright

RUN npm install -g pnpm@12.30.1
RUN mkdir -p /data && chown node:node /data

WORKDIR /app
COPY --from=builder --chown=node:node /app /app
COPY docker/entrypoint.sh /usr/local/bin/rewards-console-entrypoint
RUN chmod 755 /usr/local/bin/rewards-console-entrypoint

# 安装 Chromium 所需的系统库（与 Playwright 官方依赖保持一致；网络短暂失败时重试）。
RUN for attempt in 1 2 3; do \
      pnpm --filter @rewards-console/server exec playwright install-deps chromium \
      && break; \
      if [ "$attempt" = 3 ]; then exit 1; fi; \
      sleep 5; \
    done

# 安装虚拟显示、VNC/noVNC 与中文字体（Playwright 的系统依赖已包含 fonts-wqy-zenhei 等中文字体）。
RUN for attempt in 1 2 3; do \
      apt-get update \
        && apt-get install -y --no-install-recommends \
             xvfb x11vnc openbox novnc websockify dbus-x11 \
        && rm -rf /var/lib/apt/lists/* \
        && break; \
      if [ "$attempt" = 3 ]; then exit 1; fi; \
      rm -rf /var/lib/apt/lists/* 2>/dev/null || true; \
      sleep 5; \
    done

USER node

# 以 node 用户安装 Playwright Chromium 与 Headless Shell：有头 Chromium 用于 noVNC 远程桌面登录，
# 无头 shell 用于真实模式的任务运行。直接写入 node 自己的缓存目录，避免再 chown 一遍
# 导致镜像层重复保存数百 MB 浏览器文件。
RUN for attempt in 1 2 3; do \
      PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT=120000 \
        pnpm --filter @rewards-console/server exec playwright install chromium \
      && break; \
      if [ "$attempt" = 3 ]; then exit 1; fi; \
      sleep 5; \
    done

VOLUME ["/data"]
EXPOSE 4310 6080

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4310) + '/api/health').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/usr/local/bin/rewards-console-entrypoint"]
CMD ["pnpm", "--filter", "@rewards-console/server", "start"]
