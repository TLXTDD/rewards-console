import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, KeyRound, Languages, Monitor, Save, ShieldAlert } from 'lucide-react'
import type { AppLanguage, SettingsDto } from '@rewards-console/contracts'
import { useToast } from '../components/Toast'
import { LANGUAGE_OPTIONS, translate, useI18n, useLanguageSwitcher } from '../i18n'
import {
  Button,
  Callout,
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

export function SettingsPage() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const { t, language } = useI18n()
  const { switchLanguage } = useLanguageSwitcher()
  const [timezone, setTimezone] = useState('Asia/Shanghai')
  const [maxConcurrency, setMaxConcurrency] = useState(1)
  const [saving, setSaving] = useState(false)
  const [languageBusy, setLanguageBusy] = useState(false)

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

  useEffect(() => {
    if (!settings) return
    setTimezone(settings.timezone)
    setMaxConcurrency(settings.maxConcurrency)
  }, [settings?.timezone, settings?.maxConcurrency])

  if (settingsQuery.isLoading) {
    return (
      <div className="page-stack">
        <PageHeader eyebrow={t('系统偏好')} title={t('设置')} description={t('时区、并发、界面语言、浏览器运行说明与管理员安全。')} />
        <div className="card">
          <LoadingBlock lines={6} />
        </div>
      </div>
    )
  }

  if (settingsQuery.isError || !settings) {
    return (
      <div className="page-stack">
        <PageHeader eyebrow={t('系统偏好')} title={t('设置')} description={t('时区、并发、界面语言、浏览器运行说明与管理员安全。')} />
        <ErrorState message={getErrorMessage(settingsQuery.error)} onRetry={() => void settingsQuery.refetch()} />
      </div>
    )
  }

  const timezoneOptions = TIMEZONE_OPTIONS.includes(timezone) ? TIMEZONE_OPTIONS : [timezone, ...TIMEZONE_OPTIONS]
  const dirty = timezone !== settings.timezone || maxConcurrency !== settings.maxConcurrency

  async function saveRuntimeSettings() {
    if (saving) return
    if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1 || maxConcurrency > 4) {
      toast.push(t('最大并发账号数需要在 1–4 之间'), 'error')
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
      toast.push(t('运行设置已保存'), 'success')
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setSaving(false)
    }
  }

  async function handleLanguageChange(next: AppLanguage) {
    if (languageBusy || next === language) return
    setLanguageBusy(true)
    try {
      await switchLanguage(next)
      toast.push(translate(next, '界面语言已切换'), 'success')
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setLanguageBusy(false)
    }
  }

  async function handlePasswordChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (passwordBusy) return
    setPasswordError(null)
    if (newPassword.length < 8) {
      setPasswordError(t('新密码至少需要 8 位。'))
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t('两次输入的新密码不一致。'))
      return
    }
    setPasswordBusy(true)
    try {
      await api.post('/api/auth/password', { currentPassword, newPassword })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      toast.push(t('密码已更新，其它会话已失效。'), 'success')
    } catch (caught) {
      setPasswordError(getErrorMessage(caught))
    } finally {
      setPasswordBusy(false)
    }
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow={t('系统偏好')}
        title={t('设置')}
        description={t('控制这个控制台的运行方式、界面语言、时区与管理员安全。')}
      />

      <section className="card settings-card" id="language">
        <div className="card-head">
          <div>
            <h2>{t('界面语言')}</h2>
            <p>{t('选择控制台的显示语言，并同步到当前部署的其它浏览器。')}</p>
          </div>
          <span className="settings-sec-icon">
            <Languages size={18} aria-hidden="true" />
          </span>
        </div>
        <div className="settings-form-grid">
          <Field
            label={t('控制台语言')}
            htmlFor="settings-language"
            hint={t('切换后立即生效。之后生成的运行日志、摘要、任务说明与外发通知使用新语言；历史记录保留生成时的语言。')}
          >
            <Select
              id="settings-language"
              value={language}
              disabled={languageBusy}
              onChange={(event) => void handleLanguageChange(event.target.value as AppLanguage)}
            >
              {LANGUAGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </section>

      <section className="card settings-card">
        <div className="card-head">
          <div>
            <h2>{t('浏览器自动执行')}</h2>
            <p>{t('所有任务都通过 Playwright Chromium 访问 Microsoft Rewards。')}</p>
          </div>
          <Pill tone="warning">
            <ShieldAlert size={13} aria-hidden="true" /> {t('实验性')}
          </Pill>
        </div>
        <ul className="settings-feature-list">
          <li>
            {t(
              '已适配「会话体检」「每日活动」「必应搜索打卡」「活动与连续打卡」与「日常任务」；移动应用签到是 Bing 手机 App 专属（网页「立即签入」只跳转 App 下载页），Edge 激活等仍需手动完成，站点改版时可能失败。',
            )}
          </li>
          <li>
            {t(
              '每个账号使用独立的 Chromium profile；保存密码的账号会自动尝试登录。计划任务运行中若检测到登录失效，会用保存的密码自动重新登录一次并重试当前任务；需要验证码、二次验证、通行密钥或凭据失效时仍会转为待人工处理{where}。',
              { where: settings.liveDesktopUrl ? t('（打开下方远程登录桌面）') : t('（登录窗口会在运行服务的本机弹出）') },
            )}
          </li>
          <li>
            {t('自动完成任务可能违反 Microsoft Rewards 使用条款，账号可能被限制。不提供验证码绕过、指纹伪装或代理轮换。')}
          </li>
        </ul>

        {settings.liveDesktopUrl ? (
          <Callout tone="info" icon={<Monitor size={18} aria-hidden="true" />}>
            <strong>{t('通过远程登录桌面操作 Chromium')}</strong>
            <p>
              {t(
                '当前服务运行在 Docker 或远程环境中。到账号页或账号详情点「连接」后，会自动打开远程登录桌面（noVNC）；保存了密码的账号会自动尝试登录，验证码、二次验证或自动填写未成功时请在 Chromium 窗口中手动完成。登录窗口最长保留 10 分钟；登录成功后账号会自动变为已连接。如果浏览器拦截了弹窗，点下方链接补开即可。',
              )}
            </p>
            <p>
              <a className="text-link" href={settings.liveDesktopUrl} target="_blank" rel="noreferrer">
                {t('打开远程登录桌面')} <ExternalLink size={13} aria-hidden="true" />
              </a>
            </p>
          </Callout>
        ) : (
          <Callout tone="neutral" icon={<Monitor size={18} aria-hidden="true" />}>
            <strong>{t('登录窗口会在运行服务的本机弹出')}</strong>
            <p>{t('每个账号使用独立的 Chromium profile。到账号详情点「连接账号」，在弹出的 Chromium 窗口中完成登录或验证。')}</p>
          </Callout>
        )}
      </section>

      <section className="card settings-card">
        <div className="card-head">
          <div>
            <h2>{t('运行与调度')}</h2>
            <p>{t('时区会用于日期边界和页面时间；计划的时区各自独立，不会被这里自动修改。')}</p>
          </div>
        </div>
        <div className="settings-form-grid">
          <Field label={t('默认时区')} htmlFor="settings-timezone" hint={t('新建账号和计划的默认时区，也是「今天」的日期边界。')}>
            <Select id="settings-timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)}>
              {timezoneOptions.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={t('最大并发账号数')}
            htmlFor="settings-concurrency"
            hint={t('同时运行的账号数量上限（1–4）。排队中的账号会自动等待，单个账号仍然一次只跑一轮。')}
          >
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
          <span className="muted-text">{t('保存后立即生效。并发调小不会打断已经开始的运行。')}</span>
          <Button icon={<Save size={15} aria-hidden="true" />} variant="primary" disabled={!dirty} loading={saving} onClick={() => void saveRuntimeSettings()}>
            {t('保存运行设置')}
          </Button>
        </div>
      </section>

      <section className="card settings-card" id="security">
        <div className="card-head">
          <div>
            <h2>{t('管理员与安全')}</h2>
            <p>{t('当前管理员：{username}。修改密码后，其它已登录的会话会立即失效。', { username: settings.user.username })}</p>
          </div>
          <span className="settings-sec-icon">
            <KeyRound size={18} aria-hidden="true" />
          </span>
        </div>
        <form className="password-form" onSubmit={handlePasswordChange}>
          {passwordError ? (
            <Callout tone="danger">
              <strong>{t('密码没有修改')}</strong>
              <p>{passwordError}</p>
            </Callout>
          ) : null}
          <div className="settings-form-grid password-grid">
            <Field label={t('当前密码')} htmlFor="settings-current-password">
              <Input
                id="settings-current-password"
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </Field>
            <Field label={t('新密码')} htmlFor="settings-new-password" hint={t('至少 8 位。')}>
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
            <Field label={t('确认新密码')} htmlFor="settings-confirm-password">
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
            <span className="muted-text">{t('密码使用 scrypt 哈希保存，明文从不落盘。')}</span>
            <Button type="submit" variant="secondary" loading={passwordBusy}>
              {t('修改密码')}
            </Button>
          </div>
        </form>
      </section>

      <div className="settings-about">
        <span>Rewards Console v{settings.version}</span>
        <span>{t('单管理员 · 自托管 · SQLite')}</span>
        <span>
          {t('{accounts} 个账号 · {runs} 条运行 · {schedules} 个计划', {
            accounts: settings.stats.accounts,
            runs: settings.stats.runs,
            schedules: settings.stats.schedules,
          })}
        </span>
      </div>
    </div>
  )
}
