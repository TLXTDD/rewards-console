import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, KeyRound, Monitor, Save, ShieldAlert, Sparkles } from 'lucide-react'
import type { AppMode, SettingsDto } from '@rewards-console/contracts'
import { useToast } from '../components/Toast'
import {
  Button,
  Callout,
  ConfirmDialog,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  Pill,
  Select,
} from '../components/ui'
import { api, getErrorMessage } from '../lib/api'
import { TIMEZONE_OPTIONS } from '../lib/constants'
import { cn } from '../lib/cn'

export function SettingsPage() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [timezone, setTimezone] = useState('Asia/Shanghai')
  const [maxConcurrency, setMaxConcurrency] = useState(1)
  const [saving, setSaving] = useState(false)
  const [confirmMode, setConfirmMode] = useState<AppMode | null>(null)
  const [modeBusy, setModeBusy] = useState(false)
  const [seedBusy, setSeedBusy] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [passwordBusy, setPasswordBusy] = useState(false)

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<SettingsDto>('/api/settings'),
  })

  const settings = settingsQuery.data
  const mode = settings?.mode ?? 'demo'

  useEffect(() => {
    if (!settings) return
    setTimezone(settings.timezone)
    setMaxConcurrency(settings.maxConcurrency)
  }, [settings?.timezone, settings?.maxConcurrency])

  if (settingsQuery.isLoading) {
    return (
      <div className="page-stack">
        <PageHeader eyebrow="系统偏好" title="设置" description="运行模式、时区、并发与管理员安全。" />
        <div className="card">
          <LoadingBlock lines={6} />
        </div>
      </div>
    )
  }

  if (settingsQuery.isError || !settings) {
    return (
      <div className="page-stack">
        <PageHeader eyebrow="系统偏好" title="设置" description="运行模式、时区、并发与管理员安全。" />
        <ErrorState message={getErrorMessage(settingsQuery.error)} onRetry={() => void settingsQuery.refetch()} />
      </div>
    )
  }

  const timezoneOptions = TIMEZONE_OPTIONS.includes(timezone) ? TIMEZONE_OPTIONS : [timezone, ...TIMEZONE_OPTIONS]
  const dirty = timezone !== settings.timezone || maxConcurrency !== settings.maxConcurrency

  async function saveRuntimeSettings() {
    if (saving) return
    if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1 || maxConcurrency > 4) {
      toast.push('最大并发账号数需要在 1–4 之间', 'error')
      return
    }
    setSaving(true)
    try {
      await api.patch<SettingsDto>('/api/settings', { timezone, maxConcurrency })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['settings'] }),
        queryClient.invalidateQueries({ queryKey: ['overview'] }),
        queryClient.invalidateQueries({ queryKey: ['points'] }),
      ])
      toast.push('运行设置已保存', 'success')
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setSaving(false)
    }
  }

  async function handleModeChange() {
    if (!confirmMode || modeBusy) return
    setModeBusy(true)
    try {
      await api.patch<SettingsDto>('/api/settings', { mode: confirmMode })
      await queryClient.invalidateQueries()
      toast.push(
        confirmMode === 'live'
          ? '已切换到真实模式。请先到账号页为账号完成登录。'
          : '已切换到演示模式，账号会话已重置，请重新连接演示会话。',
        'success',
      )
      setConfirmMode(null)
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setModeBusy(false)
    }
  }

  async function handleSeed() {
    if (seedBusy) return
    setSeedBusy(true)
    try {
      await api.post('/api/demo/seed')
      await queryClient.invalidateQueries()
      toast.push('演示数据已载入', 'success')
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setSeedBusy(false)
    }
  }

  async function handlePasswordChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (passwordBusy) return
    setPasswordError(null)
    if (newPassword.length < 8) {
      setPasswordError('新密码至少需要 8 位。')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('两次输入的新密码不一致。')
      return
    }
    setPasswordBusy(true)
    try {
      await api.post('/api/auth/password', { currentPassword, newPassword })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      toast.push('密码已更新，其它会话已失效。', 'success')
    } catch (caught) {
      setPasswordError(getErrorMessage(caught))
    } finally {
      setPasswordBusy(false)
    }
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="系统偏好"
        title="设置"
        description="控制这个控制台如何运行。切换运行模式会重置账号的会话状态，改动前请先读一下说明。"
      />

      {settings.demoSeedAvailable ? (
        <section className="card seed-card">
          <div className="seed-card-copy">
            <span className="seed-icon">
              <Sparkles size={20} aria-hidden="true" />
            </span>
            <div>
              <h2>想先看看完整界面？</h2>
              <p>当前是演示模式，还没有任何账号。载入演示数据会创建 3 个示例账号、30 天积分快照、历史运行和 2 个启用计划。</p>
            </div>
          </div>
          <Button variant="secondary" icon={<Sparkles size={16} aria-hidden="true" />} loading={seedBusy} onClick={() => void handleSeed()}>
            载入演示数据
          </Button>
        </section>
      ) : null}

      <section className="card settings-card">
        <div className="card-head">
          <div>
            <h2>运行模式</h2>
            <p>
              {settings.liveDesktopUrl
                ? '演示模式在本地模拟；真实模式通过远程桌面中的 Chromium 访问 Microsoft Rewards。'
                : '演示模式在本地模拟；真实模式通过本机 Chromium 访问 Microsoft Rewards。'}
            </p>
          </div>
          <Pill tone={mode === 'demo' ? 'lime' : 'warning'}>{mode === 'demo' ? '当前：演示模式' : '当前：真实模式'}</Pill>
        </div>

        <div className="mode-options">
          <article className={cn('mode-option', mode === 'demo' && 'is-current')}>
            <div className="mode-option-head">
              <span className="mode-option-icon mode-option-icon-demo">
                <Sparkles size={20} aria-hidden="true" />
              </span>
              <div>
                <h3>演示模式</h3>
                <p>本地模拟，不访问 Microsoft</p>
              </div>
              {mode === 'demo' ? <Pill tone="success">当前模式</Pill> : null}
            </div>
            <ul>
              <li>任务、步骤与积分都是本地模拟；通知会按配置真实发送。</li>
              <li>适合先体验界面、调度和任务流程。</li>
              <li>不需要真实账号，也不会发起外部请求。</li>
            </ul>
            {mode !== 'demo' ? (
              <Button variant="secondary" onClick={() => setConfirmMode('demo')}>
                切换到演示模式
              </Button>
            ) : (
              <span className="mode-current-note">正在使用演示模式</span>
            )}
          </article>

          <article className={cn('mode-option', mode === 'live' && 'is-current')}>
            <div className="mode-option-head">
              <span className="mode-option-icon mode-option-icon-live">
                <ShieldAlert size={20} aria-hidden="true" />
              </span>
              <div>
                <h3>真实模式 <span className="experimental-tag">实验性</span></h3>
                <p>{settings.liveDesktopUrl ? '远程桌面 Chromium · 真实访问' : '本机 Playwright Chromium · 真实访问'}</p>
              </div>
              {mode === 'live' ? <Pill tone="success">当前模式</Pill> : null}
            </div>
            <ul>
              <li>已适配「会话体检」「每日活动」「必应搜索打卡」「活动与连续打卡」与「日常任务」；移动应用签到是 Bing 手机 App 专属（网页「立即签入」只跳转 App 下载页），Edge 激活等仍需手动完成，站点改版时可能失败。</li>
              <li>
                {`每个账号使用独立的 Chromium profile；保存密码的账号会自动尝试登录，验证码、二次验证或自动填写失败时需手动完成${
                  settings.liveDesktopUrl ? '（打开下方远程登录桌面）' : '（登录窗口会在运行服务的本机弹出）'
                }。`}
              </li>
              <li>自动完成任务可能违反 Microsoft Rewards 使用条款，账号可能被限制。不提供验证码绕过、指纹伪装或代理轮换。</li>
            </ul>
            {mode !== 'live' ? (
              <Button variant="danger" onClick={() => setConfirmMode('live')}>
                切换到真实模式
              </Button>
            ) : (
              <span className="mode-current-note">正在使用真实模式 · 请先到账号页重新登录</span>
            )}
          </article>
        </div>

        {settings.liveDesktopUrl ? (
          <Callout tone="info" icon={<Monitor size={18} aria-hidden="true" />}>
            <strong>真实模式：通过远程登录桌面操作 Chromium</strong>
            <p>
              当前服务运行在 Docker 或远程环境中。切换到真实模式后，先到账号详情点「连接账号」，再打开远程登录桌面（noVNC）；保存了密码的账号会自动尝试登录，验证码、二次验证或自动填写未成功时请在
              Chromium 窗口中手动完成。登录窗口最长保留 10 分钟；登录成功后账号会自动变为已连接。
            </p>
            <p>
              <a className="text-link" href={settings.liveDesktopUrl} target="_blank" rel="noreferrer">
                打开远程登录桌面 <ExternalLink size={13} aria-hidden="true" />
              </a>
            </p>
          </Callout>
        ) : null}

        <Callout tone="warning">
          <strong>切换模式会重置账号会话</strong>
          <p>所有账号的会话状态会变为「待登录」，需要重新连接。这是为了避免把演示会话误当作真实浏览器会话。账号、任务配置和历史记录会保留。</p>
        </Callout>
      </section>

      <section className="card settings-card">
        <div className="card-head">
          <div>
            <h2>运行与调度</h2>
            <p>时区会用于日期边界和页面时间；计划的时区各自独立，不会被这里自动修改。</p>
          </div>
        </div>
        <div className="settings-form-grid">
          <Field label="默认时区" htmlFor="settings-timezone" hint="新建账号和计划的默认时区，也是「今天」的日期边界。">
            <Select id="settings-timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)}>
              {timezoneOptions.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="最大并发账号数" htmlFor="settings-concurrency" hint="同时运行的账号数量上限（1–4）。排队中的账号会自动等待，单个账号仍然一次只跑一轮。">
            <Input
              id="settings-concurrency"
              type="number"
              min={1}
              max={4}
              step={1}
              value={maxConcurrency}
              onChange={(event) => setMaxConcurrency(Number(event.target.value))}
            />
          </Field>
        </div>
        <div className="settings-save-row">
          <span className="muted-text">保存后立即生效。并发调小不会打断已经开始的运行。</span>
          <Button icon={<Save size={15} aria-hidden="true" />} variant="primary" disabled={!dirty} loading={saving} onClick={() => void saveRuntimeSettings()}>
            保存运行设置
          </Button>
        </div>
      </section>

      <section className="card settings-card" id="security">
        <div className="card-head">
          <div>
            <h2>管理员与安全</h2>
            <p>当前管理员：{settings.user.username}。修改密码后，其它已登录的会话会立即失效。</p>
          </div>
          <span className="settings-sec-icon">
            <KeyRound size={18} aria-hidden="true" />
          </span>
        </div>
        <form className="password-form" onSubmit={handlePasswordChange}>
          {passwordError ? (
            <Callout tone="danger">
              <strong>密码没有修改</strong>
              <p>{passwordError}</p>
            </Callout>
          ) : null}
          <div className="settings-form-grid password-grid">
            <Field label="当前密码" htmlFor="settings-current-password">
              <Input
                id="settings-current-password"
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </Field>
            <Field label="新密码" htmlFor="settings-new-password" hint="至少 8 位。">
              <Input
                id="settings-new-password"
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
            </Field>
            <Field label="确认新密码" htmlFor="settings-confirm-password">
              <Input
                id="settings-confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                required
              />
            </Field>
          </div>
          <div className="settings-save-row">
            <span className="muted-text">密码使用 scrypt 哈希保存，明文从不落盘。</span>
            <Button type="submit" variant="secondary" loading={passwordBusy}>
              修改密码
            </Button>
          </div>
        </form>
      </section>

      <div className="settings-about">
        <span>Rewards Console v{settings.version}</span>
        <span>单管理员 · 自托管 · SQLite</span>
        <span>{settings.stats.accounts} 个账号 · {settings.stats.runs} 条运行 · {settings.stats.schedules} 个计划</span>
      </div>

      <ConfirmDialog
        open={confirmMode !== null}
        onClose={() => setConfirmMode(null)}
        onConfirm={() => void handleModeChange()}
        title={confirmMode === 'live' ? '切换到真实模式？' : '切换到演示模式？'}
        description={
          confirmMode === 'live'
            ? '切换后所有账号的会话状态会重置为「待登录」。真实模式会用 Chromium 访问 Microsoft，已适配会话体检、每日活动、必应搜索打卡、活动进度核对与日常任务；移动应用签到（Bing 手机 App 专属）、Edge 激活等仍需手动完成。请确认你了解账号风险，并手动完成登录或校验。'
            : '切换后所有账号的会话状态会重置为「待登录」，你需要重新连接演示会话。演示模式不会访问 Microsoft，任务与积分都是模拟数据。已有账号、任务配置和历史记录会保留。'
        }
        confirmLabel={confirmMode === 'live' ? '切换并重置会话' : '切换到演示模式'}
        tone={confirmMode === 'live' ? 'danger' : 'primary'}
        busy={modeBusy}
      />
    </div>
  )
}
