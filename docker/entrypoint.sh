#!/bin/sh
# Rewards Console 容器入口。
# 先启动 Xvfb、openbox、x11vnc 与 noVNC（websockify），让有头 Chromium 能在
# 无显示器的容器里运行，并允许用户通过浏览器手动完成真实模式登录；
# 随后再启动 API 与 Web 管理台。
set -eu

# 纯演示或无桌面场景可用 LIVE_DESKTOP_ENABLED=false 直接运行应用，不启动虚拟桌面。
if [ "${LIVE_DESKTOP_ENABLED:-true}" != "true" ]; then
  exec "$@"
fi

export DISPLAY="${DISPLAY:-:99}"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/tmp/runtime-node}"
mkdir -p "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"

DISPLAY_NUM="${DISPLAY#:}"
SCREEN="${LIVE_DESKTOP_SCREEN:-1680x1050x24}"
VNC_PORT="${VNC_PORT:-5900}"
NOVNC_PORT="${NOVNC_PORT:-6080}"
NOVNC_WEB="${NOVNC_WEB:-/usr/share/novnc}"
AUX_PIDS=""

log() {
  echo "[虚拟桌面] $*"
}

cleanup_aux() {
  for pid in $AUX_PIDS; do
    kill -TERM "$pid" 2>/dev/null || true
  done
}

cleanup() {
  trap - TERM INT EXIT
  if [ -n "${APP_PID:-}" ]; then
    kill -TERM "$APP_PID" 2>/dev/null || true
  fi
  cleanup_aux
  wait 2>/dev/null || true
  exit 0
}
trap cleanup TERM INT
trap cleanup_aux EXIT

# 容器重启时可能残留上一次的 X 锁文件。
rm -f "/tmp/.X${DISPLAY_NUM}-lock" "/tmp/.X11-unix/X${DISPLAY_NUM}" 2>/dev/null || true

log "正在启动虚拟显示 Xvfb（${DISPLAY}，${SCREEN}）…"
Xvfb "$DISPLAY" -screen 0 "$SCREEN" -nolisten tcp -ac +extension GLX +render -noreset >/tmp/xvfb.log 2>&1 &
AUX_PIDS="$AUX_PIDS $!"

# 等待 X 套接字就绪，最多约 10 秒。
waited=0
while [ ! -S "/tmp/.X11-unix/X${DISPLAY_NUM}" ] && [ "$waited" -lt 100 ]; do
  sleep 0.1
  waited=$((waited + 1))
done
if [ ! -S "/tmp/.X11-unix/X${DISPLAY_NUM}" ]; then
  log "Xvfb 未能在 10 秒内就绪：" >&2
  cat /tmp/xvfb.log >&2 || true
  exit 1
fi

openbox --sm-disable >/tmp/openbox.log 2>&1 &
AUX_PIDS="$AUX_PIDS $!"
x11vnc -display "$DISPLAY" -rfbport "$VNC_PORT" -localhost -forever -shared -nopw -quiet -noxdamage >/tmp/x11vnc.log 2>&1 &
AUX_PIDS="$AUX_PIDS $!"
websockify --web="$NOVNC_WEB" "$NOVNC_PORT" "127.0.0.1:$VNC_PORT" >/tmp/websockify.log 2>&1 &
WEBSOCKIFY_PID=$!
AUX_PIDS="$AUX_PIDS $WEBSOCKIFY_PID"

# 给 websockify 一点启动时间并确认它仍在运行；失败时尽早暴露日志。
sleep 1
if ! kill -0 "$WEBSOCKIFY_PID" 2>/dev/null; then
  log "noVNC/websockify 启动失败：" >&2
  cat /tmp/websockify.log >&2 || true
  exit 1
fi

log "noVNC 登录桌面已就绪：容器内端口 ${NOVNC_PORT}（宿主默认映射到 127.0.0.1:${NOVNC_PORT}）"
log "真实模式点「连接账号」后，Chromium 会显示在这个远程桌面里；如账号保存了密码会自动尝试登录，验证码/二次验证仍需手动完成。"

# 应用作为子进程运行；它退出时入口脚本随之退出，容器由 Compose 按重启策略处理。
pnpm --filter @rewards-console/server start &
APP_PID=$!
wait "$APP_PID"
