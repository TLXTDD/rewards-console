const DESKTOP_WINDOW_NAME = 'rewards-console-remote-desktop'
const PLACEHOLDER_HTML_TITLE = '正在打开远程登录桌面…'

export interface ReservedDesktopWindow {
  popup: Window | null
  url: string
}

/**
 * 在点击「连接账号 / 重新登录」时同步预留一个标签页。
 *
 * 浏览器只允许在用户手势内打开新窗口；如果等连接接口返回后再 window.open，
 * Chromium 等浏览器往往会把它当成弹窗拦截。这里先同步打开一个占位窗口，
 * 接口成功后再跳到 noVNC；如果同名远程桌面已经打开，则直接复用并聚焦它。
 */
export function reserveRemoteDesktopWindow(url: string | null): ReservedDesktopWindow | null {
  if (!url) return null
  let popup: Window | null = null
  try {
    // 同名标签页可复用；不设置 noopener，否则浏览器会把新窗口放进独立的浏览上下文组，
    // 之后 window.open('', DESKTOP_WINDOW_NAME) 就找不到它，会重复弹窗。
    // 目标地址来自运维配置的 LIVE_DESKTOP_URL（与 noVNC 同等可信）。
    popup = window.open('', DESKTOP_WINDOW_NAME)
  } catch {
    popup = null
  }
  if (popup) {
    try {
      if (popup.location.href === 'about:blank') {
        popup.document.title = PLACEHOLDER_HTML_TITLE
        popup.document.body.style.cssText =
          'margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;' +
          'font:15px/1.7 system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;' +
          'color:#283e2c;background:#f7f5ee;text-align:center;'
        popup.document.body.textContent = '正在打开远程登录桌面，请稍候…'
      }
    } catch {
      // 同名远程桌面标签页已经存在（跨域），保持它当前的登录界面不动。
    }
  }
  return { popup, url }
}

/**
 * 连接接口成功后把预留窗口导航到远程桌面；若已存在同名标签页，只聚焦不刷新，
 * 避免打断正在进行的登录。返回是否成功把远程桌面展示给了用户。
 */
export function revealRemoteDesktopWindow(reserved: ReservedDesktopWindow | null): boolean {
  if (!reserved) return false
  const { popup, url } = reserved
  if (popup && !popup.closed) {
    try {
      if (popup.location.href === 'about:blank') popup.location.replace(url)
      popup.focus()
      return true
    } catch {
      // 跨域说明它已经是打开着的远程桌面页面，直接聚焦即可。
      try {
        popup.focus()
        return true
      } catch {
        // 落到下面的直接打开尝试。
      }
    }
  }
  return openRemoteDesktop(url)
}

/** 弹窗被拦截或预留窗口被手动关闭时的兜底打开（可能仍被浏览器拦截）。 */
export function openRemoteDesktop(url: string): boolean {
  try {
    const popup = window.open(url, DESKTOP_WINDOW_NAME)
    if (!popup) return false
    popup.focus()
    return true
  } catch {
    return false
  }
}

/** 连接接口失败时关闭尚未导航的占位页；已经打开的远程桌面标签页保持不变。 */
export function discardReservedRemoteDesktopWindow(reserved: ReservedDesktopWindow | null): void {
  const popup = reserved?.popup
  if (!popup || popup.closed) return
  try {
    if (popup.location.href === 'about:blank') popup.close()
  } catch {
    // 跨域远程桌面已打开，保留它。
  }
}
