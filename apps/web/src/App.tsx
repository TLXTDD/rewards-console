import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { LoaderCircle, Sparkles } from 'lucide-react'
import type { AuthStatusDto } from '@rewards-console/contracts'
import { api, getErrorMessage } from './lib/api'
import { ToastProvider } from './components/Toast'
import { AppShell } from './components/AppShell'
import { Button } from './components/ui'
import { I18nProvider, useI18n } from './i18n'
import { AuthPage } from './pages/AuthPage'
import { OverviewPage } from './pages/OverviewPage'
import { AccountsPage } from './pages/AccountsPage'
import { AccountDetailPage } from './pages/AccountDetailPage'
import { TasksPage } from './pages/TasksPage'
import { SchedulesPage } from './pages/SchedulesPage'
import { RunsPage } from './pages/RunsPage'
import { RunDetailPage } from './pages/RunDetailPage'
import { PointsPage } from './pages/PointsPage'
import { NotificationsPage } from './pages/NotificationsPage'
import { SettingsPage } from './pages/SettingsPage'
import { NotFoundPage } from './pages/NotFoundPage'

function SplashScreen() {
  const { t } = useI18n()
  return (
    <div className="splash-screen">
      <div className="splash-brand">
        <span className="brand-mark splash-brand-mark">
          <Sparkles size={22} aria-hidden="true" />
        </span>
        <div>
          <strong>Rewards Console</strong>
          <span>{t('奖励控制台')}</span>
        </div>
      </div>
      <div className="splash-loading">
        <LoaderCircle size={18} className="spin" aria-hidden="true" />
        {t('正在打开任务台…')}
      </div>
    </div>
  )
}

function BootError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useI18n()
  return (
    <div className="splash-screen">
      <div className="boot-error">
        <div className="splash-brand">
          <span className="brand-mark splash-brand-mark">
            <Sparkles size={22} aria-hidden="true" />
          </span>
          <div>
            <strong>Rewards Console</strong>
            <span>{t('奖励控制台')}</span>
          </div>
        </div>
        <h1>{t('暂时连不上管理服务')}</h1>
        <p>{message}</p>
        <p className="boot-error-hint">{t('请确认服务端已启动，然后重试。数据不会因此丢失。')}</p>
        <Button variant="primary" onClick={onRetry}>
          {t('再试一次')}
        </Button>
      </div>
    </div>
  )
}

function Root() {
  const queryClient = useQueryClient()
  const location = useLocation()
  const statusQuery = useQuery({
    queryKey: ['auth-status'],
    queryFn: () => api.get<AuthStatusDto>('/api/auth/status'),
    retry: false,
  })

  useEffect(() => {
    const handler = () => {
      void queryClient.invalidateQueries({ queryKey: ['auth-status'] })
    }
    window.addEventListener('rc:unauthorized', handler)
    return () => window.removeEventListener('rc:unauthorized', handler)
  }, [queryClient])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])

  if (statusQuery.isPending) return <SplashScreen />
  if (statusQuery.isError) {
    return <BootError message={getErrorMessage(statusQuery.error)} onRetry={() => void statusQuery.refetch()} />
  }

  const status = statusQuery.data
  if (status.setupRequired) {
    if (location.pathname !== '/setup') return <Navigate to="/setup" replace />
    return <AuthPage mode="setup" />
  }
  if (!status.authenticated) {
    if (location.pathname !== '/login') return <Navigate to="/login" replace />
    return <AuthPage mode="login" />
  }
  if (location.pathname === '/login' || location.pathname === '/setup') {
    return <Navigate to="/" replace />
  }

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<OverviewPage />} />
        <Route path="accounts" element={<AccountsPage />} />
        <Route path="accounts/:id" element={<AccountDetailPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="schedules" element={<SchedulesPage />} />
        <Route path="runs" element={<RunsPage />} />
        <Route path="runs/:id" element={<RunDetailPage />} />
        <Route path="points" element={<PointsPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <I18nProvider>
      <BrowserRouter>
        <ToastProvider>
          <Root />
        </ToastProvider>
      </BrowserRouter>
    </I18nProvider>
  )
}
