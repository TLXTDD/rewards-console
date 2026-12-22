import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bell,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  History,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Play,
  Settings,
  Sparkles,
  TrendingUp,
  Users,
  X,
  ShieldAlert,
} from 'lucide-react'
import type { AuthStatusDto, OverviewDto, SettingsDto } from '@rewards-console/contracts'
import { api, getErrorMessage } from '../lib/api'
import { cn } from '../lib/cn'
import { Avatar } from './status'
import { Button, IconButton, Spinner } from './ui'
import { useToast } from './Toast'
import { RunDialogProvider, useRunDialog } from './RunDialog'

const navGroups: {
  label: string
  items: { to: string; label: string; icon: typeof LayoutDashboard; end?: boolean }[]
}[] = [
  {
    label: '工作台',
    items: [
      { to: '/', label: '概览', icon: LayoutDashboard, end: true },
      { to: '/accounts', label: '账号', icon: Users },
    ],
  },
  {
    label: '自动化',
    items: [
      { to: '/tasks', label: '任务', icon: ListChecks },
      { to: '/schedules', label: '计划', icon: CalendarClock },
      { to: '/runs', label: '运行记录', icon: History },
    ],
  },
  {
    label: '洞察与通知',
    items: [
      { to: '/points', label: '积分', icon: TrendingUp },
      { to: '/notifications', label: '通知', icon: Bell },
    ],
  },
  {
    label: '系统',
    items: [{ to: '/settings', label: '设置', icon: Settings }],
  },
]

function pageTitle(pathname: string): string {
  if (pathname === '/') return '概览'
  if (pathname === '/accounts') return '账号'
  if (pathname.startsWith('/accounts/')) return '账号详情'
  if (pathname === '/tasks') return '任务'
  if (pathname === '/schedules') return '计划'
  if (pathname === '/runs') return '运行记录'
  if (pathname.startsWith('/runs/')) return '运行详情'
  if (pathname === '/points') return '积分'
  if (pathname === '/notifications') return '通知'
  if (pathname === '/settings') return '设置'
  return '页面不存在'
}

export function AppShell() {
  return (
    <RunDialogProvider>
      <Shell />
    </RunDialogProvider>
  )
}

function Shell() {
  const queryClient = useQueryClient()
  const location = useLocation()
  const toast = useToast()
  const { openRun } = useRunDialog()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const userMenuRef = useRef<HTMLDivElement>(null)

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<SettingsDto>('/api/settings'),
  })
  const overviewQuery = useQuery({
    queryKey: ['overview'],
    queryFn: () => api.get<OverviewDto>('/api/overview'),
    refetchInterval: 30_000,
  })

  const settings = settingsQuery.data
  const mode = settings?.mode ?? 'demo'
  const liveDesktopUrl = settings?.liveDesktopUrl ?? null
  const username = settings?.user.username ?? '管理员'
  const title = pageTitle(location.pathname)
  const attentionCount = overviewQuery.data?.attention.length ?? 0

  useEffect(() => {
    setMobileOpen(false)
    setUserMenuOpen(false)
    window.scrollTo(0, 0)
  }, [location.pathname])

  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileOpen])

  useEffect(() => {
    if (!userMenuOpen) return
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setUserMenuOpen(false)
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setUserMenuOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('touchstart', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('touchstart', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [userMenuOpen])

  async function handleLogout() {
    if (loggingOut) return
    setLoggingOut(true)
    try {
      await api.post('/api/auth/logout')
    // 清空所有管理类缓存查询，但明确告诉 Root 的 auth-status 实时观察者：
    // 当前浏览器已经退出登录。只调用 clear() 会让观察者继续显示过期的已登录数据。
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'auth-status' })
      queryClient.setQueryData<AuthStatusDto>(['auth-status'], {
        setupRequired: false,
        authenticated: false,
      })
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
      setLoggingOut(false)
    }
  }

  return (
    <div className="app-frame">
      <div
        className={cn('sidebar-backdrop', mobileOpen && 'is-open')}
        aria-hidden="true"
        onClick={() => setMobileOpen(false)}
      />
      <aside id="app-sidebar" className={cn('sidebar', mobileOpen && 'is-open')} aria-label="主导航">
        <div className="sidebar-top">
          <Link to="/" className="brand" onClick={() => setMobileOpen(false)} aria-label="Rewards Console 首页">
            <span className="brand-mark">
              <Sparkles size={19} aria-hidden="true" />
            </span>
            <span className="brand-copy">
              <strong>Rewards Console</strong>
              <small>奖励控制台</small>
            </span>
          </Link>
          <IconButton className="sidebar-close" label="关闭导航" onClick={() => setMobileOpen(false)}>
            <X size={18} aria-hidden="true" />
          </IconButton>
        </div>

        <nav className="sidebar-nav">
          {navGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <p className="nav-label">{group.label}</p>
              {group.items.map((item) => {
                const Icon = item.icon
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) => cn('nav-item', isActive && 'is-active')}
                    onClick={() => setMobileOpen(false)}
                  >
                    <Icon size={18} aria-hidden="true" />
                    <span>{item.label}</span>
                    {item.to === '/accounts' && attentionCount > 0 ? (
                      <span className="nav-badge" aria-label={`${attentionCount} 个账号需要关注`}>
                        {attentionCount}
                      </span>
                    ) : null}
                  </NavLink>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <Link to="/settings" className={cn('sidebar-mode', `sidebar-mode-${mode}`)} onClick={() => setMobileOpen(false)}>
            <span className="sidebar-mode-icon">
              {mode === 'demo' ? <Sparkles size={16} aria-hidden="true" /> : <ShieldAlert size={16} aria-hidden="true" />}
            </span>
            <span className="sidebar-mode-copy">
              <strong>{mode === 'demo' ? '演示模式' : '真实模式'}</strong>
              <small>
                {mode === 'demo'
                  ? '本地模拟，不访问 Microsoft'
                  : liveDesktopUrl
                    ? '远程桌面 Chromium · 实验性'
                    : 'Chromium 任务 · 实验性'}
              </small>
            </span>
            <ChevronRight size={15} aria-hidden="true" />
          </Link>
          <p className="sidebar-version">v{settings?.version ?? '0.1.0'} · 自托管 · SQLite</p>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <IconButton className="mobile-menu-btn" label="打开导航" onClick={() => setMobileOpen(true)}>
              <Menu size={20} aria-hidden="true" />
            </IconButton>
            <nav className="topbar-crumb" aria-label="面包屑">
              <span className="crumb-root">控制台</span>
              <ChevronRight size={13} aria-hidden="true" />
              <span className="crumb-current">{title}</span>
            </nav>
          </div>
          <div className="topbar-actions">
            <span className={cn('mode-chip', `mode-chip-${mode}`)}>
              <i aria-hidden="true" />
              {mode === 'demo' ? '演示模式' : '真实模式'}
            </span>
            <Button
              variant="primary"
              size="sm"
              icon={<Play size={15} aria-hidden="true" />}
              onClick={() => openRun()}
              className="topbar-run"
            >
              立即运行
            </Button>
            <div className="user-menu" ref={userMenuRef}>
              <button
                type="button"
                className="user-menu-trigger"
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
                onClick={() => setUserMenuOpen((open) => !open)}
              >
                <Avatar name={username} size="sm" />
                <span className="user-name">{username}</span>
                <ChevronDown size={14} aria-hidden="true" />
              </button>
              {userMenuOpen ? (
                <div className="user-pop" role="menu">
                  <div className="user-pop-head">
                    <Avatar name={username} size="md" />
                    <div>
                      <strong>{username}</strong>
                      <small>唯一管理员</small>
                    </div>
                  </div>
                  <Link to="/settings" role="menuitem" className="user-pop-item" onClick={() => setUserMenuOpen(false)}>
                    <Settings size={16} aria-hidden="true" /> 设置与账号安全
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    className="user-pop-item user-pop-danger"
                    onClick={() => void handleLogout()}
                    disabled={loggingOut}
                  >
                    {loggingOut ? <Spinner size={15} /> : <LogOut size={16} aria-hidden="true" />}
                    {loggingOut ? '正在退出…' : '退出登录'}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main className="page-content">
          {mode === 'demo' ? (
            <div className="mode-banner mode-banner-demo" role="status">
              <span className="mode-banner-icon">
                <Sparkles size={17} aria-hidden="true" />
              </span>
              <p>
                <strong>演示模式</strong>
                <span>任务与积分都是本地模拟，不会访问 Microsoft 账号。</span>
              </p>
              <Link to="/settings" className="mode-banner-link">
                切换模式 <ChevronRight size={14} aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <div className="mode-banner mode-banner-live" role="status">
              <span className="mode-banner-icon">
                <ShieldAlert size={17} aria-hidden="true" />
              </span>
              <p>
                <strong>真实模式 · 实验性</strong>
                <span>
                  {`只有会话体检与桌面搜索已适配；其他任务会如实失败。登录或校验请在${
                    liveDesktopUrl ? '连接账号后打开的远程桌面' : '本机浏览器'
                  }中完成。`}
                </span>
              </p>
              <Link to="/settings" className="mode-banner-link">
                查看说明 <ChevronRight size={14} aria-hidden="true" />
              </Link>
            </div>
          )}

          <Outlet />

          <footer className="app-footer">
            <span>Rewards Console v{settings?.version ?? '0.1.0'}</span>
            <span>数据保存在本机 · 自托管 · SQLite</span>
          </footer>
        </main>
      </div>
    </div>
  )
}
