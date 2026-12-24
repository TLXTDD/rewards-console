import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ExternalLink,
  KeyRound,
  Link2,
  Monitor,
  Pencil,
  Play,
  Save,
  Trash2,
  Unlink,
} from 'lucide-react'
import type {
  AccountDto,
  AccountTaskSetting,
  RunDto,
  SettingsDto,
  TaskCatalogItem,
  TaskConfigField,
  TaskConfigValue,
} from '@rewards-console/contracts'
import { AccountDialog } from '../components/AccountDialog'
import { useRunDialog } from '../components/RunDialog'
import { RunList } from '../components/RunList'
import { Avatar, RunStatusBadge, SessionBadge } from '../components/status'
import { TaskGlyph, TaskVisual } from '../components/taskVisuals'
import { useToast } from '../components/Toast'
import {
  Button,
  Callout,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  Pill,
  Switch,
} from '../components/ui'
import { api, getErrorMessage } from '../lib/api'
import { cn } from '../lib/cn'
import { formatDateTime, formatNumber, formatRelative } from '../lib/format'
import {
  discardReservedRemoteDesktopWindow,
  reserveRemoteDesktopWindow,
  revealRemoteDesktopWindow,
} from '../lib/remote-desktop'
import { useI18n } from '../i18n'

interface AccountDetailData {
  account: AccountDto
  tasks: AccountTaskSetting[]
  recentRuns: RunDto[]
}

export function AccountDetailPage() {
  const { id } = useParams<{ id: string }>()
  const accountId = id ?? ''
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const toast = useToast()
  const { t } = useI18n()
  const { openRun } = useRunDialog()
  const [editOpen, setEditOpen] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [disconnectOpen, setDisconnectOpen] = useState(false)
  const [disconnectBusy, setDisconnectBusy] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)

  const detailQuery = useQuery({
    queryKey: ['account', accountId],
    queryFn: () => api.get<AccountDetailData>(`/api/accounts/${accountId}`),
    // 一旦开始删除就停止后台轮询；否则在途的 4 秒刷新可能在 DELETE 之后返回，
    // 并在控制台留下噪音般的 404。
    refetchInterval: deleteBusy ? false : 4_000,
    enabled: Boolean(accountId),
  })
  const catalogQuery = useQuery({
    queryKey: ['tasks'],
    queryFn: () => api.get<{ tasks: TaskCatalogItem[] }>('/api/tasks').then((body) => body.tasks),
  })
  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<SettingsDto>('/api/settings'),
  })

  const data = detailQuery.data

  async function invalidateAccount() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['account', accountId] }),
      queryClient.invalidateQueries({ queryKey: ['accounts'] }),
      queryClient.invalidateQueries({ queryKey: ['overview'] }),
      queryClient.invalidateQueries({ queryKey: ['tasks'] }),
    ])
  }

  async function handleConnect() {
    if (!data || connecting) return
    // 必须在点击事件里同步预留标签页，否则连接接口返回后再开窗会被浏览器拦截。
    const desktopWindow = reserveRemoteDesktopWindow(liveDesktopUrl)
    setConnecting(true)
    try {
      const response = await api.post<{ account: AccountDto; message?: string }>(`/api/accounts/${accountId}/connect`)
      if (liveDesktopUrl) {
        const opened = revealRemoteDesktopWindow(desktopWindow)
        toast.push(
          opened
            ? response.message ?? t('登录窗口已打开，已自动打开远程登录桌面。')
            : t('登录窗口已打开，但浏览器拦截了远程桌面弹窗。请点击页面上的「打开远程登录桌面」。'),
          opened ? 'success' : 'info',
        )
      } else {
        toast.push(response.message ?? t('连接请求已发送'), 'success')
      }
      await invalidateAccount()
    } catch (caught) {
      discardReservedRemoteDesktopWindow(desktopWindow)
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setConnecting(false)
    }
  }

  async function handleDisconnect() {
    if (disconnectBusy) return
    setDisconnectBusy(true)
    try {
      await api.post(`/api/accounts/${accountId}/disconnect`)
      toast.push(t('账号会话已断开'), 'success')
      setDisconnectOpen(false)
      await invalidateAccount()
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setDisconnectBusy(false)
    }
  }

  async function handleDelete() {
    if (deleteBusy) return
    setDeleteBusy(true)
    try {
      await queryClient.cancelQueries({ queryKey: ['account', accountId] })
      await api.delete(`/api/accounts/${accountId}`)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['overview'] }),
        queryClient.invalidateQueries({ queryKey: ['tasks'] }),
        queryClient.invalidateQueries({ queryKey: ['settings'] }),
        queryClient.invalidateQueries({ queryKey: ['runs'] }),
        queryClient.invalidateQueries({ queryKey: ['points'] }),
      ])
      toast.push(t('账号已删除'), 'success')
      navigate('/accounts', { replace: true })
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
      setDeleteBusy(false)
      setDeleteOpen(false)
    }
  }

  if (detailQuery.isLoading) {
    return (
      <div className="page-stack">
        <Link to="/accounts" className="back-link">
          <ArrowLeft size={15} aria-hidden="true" /> {t('账号列表')}
        </Link>
        <div className="card">
          <LoadingBlock lines={6} />
        </div>
      </div>
    )
  }

  if (detailQuery.isError || !data) {
    return (
      <div className="page-stack">
        <Link to="/accounts" className="back-link">
          <ArrowLeft size={15} aria-hidden="true" /> {t('账号列表')}
        </Link>
        <ErrorState message={getErrorMessage(detailQuery.error)} onRetry={() => void detailQuery.refetch()} />
      </div>
    )
  }

  const { account, tasks, recentRuns } = data
  const catalog = catalogQuery.data ?? []
  const connected = account.sessionState === 'connected'
  const tone = !account.enabled ? 'muted' : connected ? 'success' : account.sessionState === 'needs_human' ? 'warning' : 'muted'
  const hasTasks = tasks.length > 0
  const liveDesktopUrl = settingsQuery.data?.liveDesktopUrl ?? null

  return (
    <div className="page-stack">
      <div className="detail-topline">
        <Link to="/accounts" className="back-link">
          <ArrowLeft size={15} aria-hidden="true" /> {t('账号列表')}
        </Link>
        <span className="detail-id">ID · {account.id}</span>
      </div>

      <section className="card account-hero">
        <div className="account-hero-main">
          <Avatar name={account.name} size="xl" />
          <div className="account-hero-copy">
            <div className="account-title-row">
              <h1>{account.name}</h1>
              {account.enabled ? (
                <SessionBadge state={account.sessionState} />
              ) : (
                <Pill tone="muted">{t('已停用')}</Pill>
              )}
            </div>
            <p className="account-hero-email">{account.email}</p>
            <div className="meta-pills">
              <Pill tone="neutral">{t('语言 {locale}', { locale: account.locale })}</Pill>
              <Pill tone="neutral">{t('时区 {timezone}', { timezone: account.timezone })}</Pill>
              {account.hasPassword ? (
                <Pill tone="neutral" icon={<KeyRound size={12} aria-hidden="true" />}>
                  {t('已保存密码')}
                </Pill>
              ) : null}
              {account.hasTotp ? (
                <Pill tone="neutral" icon={<KeyRound size={12} aria-hidden="true" />}>
                  {t('已保存 TOTP')}
                </Pill>
              ) : null}
            </div>
            {account.notes ? <p className="account-notes">{account.notes}</p> : null}
          </div>
        </div>
        <div className="account-hero-actions">
          {connected && account.enabled ? (
            <Button variant="primary" icon={<Play size={15} aria-hidden="true" />} onClick={() => openRun([account.id])}>
              {t('立即运行')}
            </Button>
          ) : null}
          {!connected ? (
            <Button
              variant="primary"
              icon={<Link2 size={15} aria-hidden="true" />}
              loading={connecting}
              onClick={() => void handleConnect()}
            >
              {t('连接账号')}
            </Button>
          ) : null}
          {connected ? (
            <Button variant="secondary" icon={<Link2 size={15} aria-hidden="true" />} loading={connecting} onClick={() => void handleConnect()}>
              {t('重新登录')}
            </Button>
          ) : null}
          <Button variant="secondary" icon={<Pencil size={15} aria-hidden="true" />} onClick={() => setEditOpen(true)}>
            {t('编辑账号')}
          </Button>
        </div>
      </section>

      {liveDesktopUrl ? (
        <Callout tone="info" icon={<Monitor size={18} aria-hidden="true" />}>
          <strong>{t('登录在远程桌面中完成')}</strong>
          <p>
            {account.hasPassword
              ? t(
                  '点击「连接账号」后，Chromium 会在服务器上的虚拟桌面中打开，并尝试用已保存的密码自动登录，同时自动打开远程登录桌面（noVNC）。如出现验证码、二次验证或自动填写未成功，请在远程桌面里的 Chromium 窗口中手动完成。登录成功后本页会自动更新为「已连接」。登录窗口最长保留 10 分钟；如果浏览器拦截了弹窗，可点下方链接打开。',
                )
              : t(
                  '点击「连接账号」后，Chromium 会在服务器上的虚拟桌面中打开，同时自动打开远程登录桌面（noVNC）。如出现验证码、二次验证或自动填写未成功，请在远程桌面里的 Chromium 窗口中手动完成。登录成功后本页会自动更新为「已连接」。登录窗口最长保留 10 分钟；如果浏览器拦截了弹窗，可点下方链接打开。',
                )}
          </p>
          <p>
            <a className="text-link" href={liveDesktopUrl} target="_blank" rel="noreferrer">
              {t('打开远程登录桌面')} <ExternalLink size={13} aria-hidden="true" />
            </a>
          </p>
        </Callout>
      ) : null}

      {!account.enabled ? (
        <Callout tone="neutral">
          <strong>{t('这个账号已停用')}</strong>
          <p>{t('它不会参与计划调度或立即运行。到「编辑账号」里重新启用后，再连接并运行任务。')}</p>
        </Callout>
      ) : !connected ? (
        <Callout tone={account.sessionState === 'needs_human' ? 'warning' : 'neutral'}>
          <strong>
            {account.sessionState === 'needs_human' ? t('需要你处理后再继续') : t('这个账号还没有连接')}
          </strong>
          <p>
            {account.sessionMessage ||
              t('点击上方「连接账号」完成会话连接。连接成功后才可立即运行任务。')}
          </p>
        </Callout>
      ) : null}

      <section className="detail-stats" aria-label={t('账号摘要')}>
        <div className="detail-stat card">
          <span>{t('可用积分')}</span>
          <strong>{formatNumber(account.points)}</strong>
          <small>{t('累计 {points}', { points: formatNumber(account.lifetimePoints) })}</small>
        </div>
        <div className="detail-stat card">
          <span>{t('上次运行')}</span>
          <strong className="detail-stat-text">{formatRelative(account.lastRunAt)}</strong>
          <small>{account.lastRunAt ? formatDateTime(account.lastRunAt) : t('还没有运行记录')}</small>
        </div>
        <div className="detail-stat card">
          <span>{t('已启用任务')}</span>
          <strong>{account.enabledTaskCount}<em> / {tasks.length}</em></strong>
          <small>{t('按账号时区计算每日完成')}</small>
        </div>
      </section>

      <section className="card tasks-panel">
        <div className="card-head">
          <div>
            <h2>{t('任务设置')}</h2>
            <p>{t('每个任务都可以单独开关和配置；修改后下一轮运行生效。')}</p>
          </div>
        </div>
        {!hasTasks ? (
          <EmptyState title={t('任务目录还在加载')} description={t('如果没有自动出现，请刷新页面。')} />
        ) : (
          <div className="account-task-list">
            {tasks.map((setting) => {
              const meta = catalog.find((task) => task.id === setting.taskId)
              if (!meta) {
                return (
                  <div className="account-task-card is-unknown" key={setting.taskId}>
                    <div>
                      <strong>{setting.taskId}</strong>
                      <p>{t('这个任务在本次版本里没有注册，可能来自更高版本。已保留它的配置。')}</p>
                    </div>
                    <Switch
                      label={t('启用 {name}', { name: setting.taskId })}
                      checked={setting.enabled}
                      onChange={() => undefined}
                      disabled
                    />
                  </div>
                )
              }
              return (
                <AccountTaskEditor
                  key={setting.taskId}
                  accountId={accountId}
                  accountTimezone={account.timezone}
                  meta={meta}
                  setting={setting}
                />
              )
            })}
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>{t('最近运行')}</h2>
            <p>{t('这个账号最近的运行记录')}</p>
          </div>
          <Link to="/runs" className="text-link">
            {t('全部记录')} <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
        {recentRuns.length > 0 ? (
          <RunList runs={recentRuns} hideAccount />
        ) : (
          <p className="muted-empty">{t('这个账号还没有运行记录。')}</p>
        )}
      </section>

      <section className="card danger-card">
        <div className="card-head">
          <div>
            <h2>{t('连接与数据')}</h2>
            <p>{t('断开只会重置当前会话，不会删除账号。删除账号会一并移除它的运行历史与积分快照。')}</p>
          </div>
        </div>
        <div className="danger-actions">
          <Button
            variant="secondary"
            icon={<Unlink size={15} aria-hidden="true" />}
            disabled={account.sessionState === 'unlinked'}
            onClick={() => setDisconnectOpen(true)}
          >
            {t('断开账号会话')}
          </Button>
          <Button variant="danger" icon={<Trash2 size={15} aria-hidden="true" />} onClick={() => setDeleteOpen(true)}>
            {t('删除账号')}
          </Button>
        </div>
      </section>

      <AccountDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        account={account}
        defaultTimezone={settingsQuery.data?.timezone ?? account.timezone}
      />

      <ConfirmDialog
        open={disconnectOpen}
        onClose={() => setDisconnectOpen(false)}
        onConfirm={() => void handleDisconnect()}
        title={t('断开账号会话？')}
        description={t('断开「{name}」后，它的状态会变为待登录，计划会跳过它，直到你重新连接。', {
          name: account.name,
        })}
        confirmLabel={t('断开会话')}
        busy={disconnectBusy}
      />

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void handleDelete()}
        title={t('删除账号「{name}」？', { name: account.name })}
        description={t('这会删除这个账号的任务配置、运行历史、积分快照和浏览器 profile，且无法恢复。')}
        confirmLabel={t('删除账号')}
        busy={deleteBusy}
      />
    </div>
  )
}

function AccountTaskEditor({
  accountId,
  accountTimezone,
  meta,
  setting,
}: {
  accountId: string
  accountTimezone: string
  meta: TaskCatalogItem
  setting: AccountTaskSetting
}) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const { t } = useI18n()
  const [enabled, setEnabled] = useState(setting.enabled)
  const [config, setConfig] = useState(setting.config)
  const [toggling, setToggling] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setEnabled(setting.enabled)
  }, [setting.enabled])

  useEffect(() => {
    setConfig(setting.config)
  }, [JSON.stringify(setting.config)])

  const dirty = JSON.stringify(config) !== JSON.stringify(setting.config)
  const hasFields = meta.configFields.length > 0

  async function invalidate() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['account', accountId] }),
      queryClient.invalidateQueries({ queryKey: ['accounts'] }),
      queryClient.invalidateQueries({ queryKey: ['tasks'] }),
      queryClient.invalidateQueries({ queryKey: ['overview'] }),
    ])
  }

  async function handleToggle(next: boolean) {
    if (toggling) return
    setEnabled(next)
    setToggling(true)
    try {
      await api.put(`/api/accounts/${accountId}/tasks/${meta.id}`, { enabled: next })
      await invalidate()
      toast.push(next ? t('已启用「{name}」', { name: meta.name }) : t('已停用「{name}」', { name: meta.name }), 'success')
    } catch (caught) {
      setEnabled(!next)
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setToggling(false)
    }
  }

  async function handleSave() {
    if (saving) return
    setSaving(true)
    try {
      await api.put(`/api/accounts/${accountId}/tasks/${meta.id}`, { config })
      await invalidate()
      toast.push(t('「{name}」的配置已保存', { name: meta.name }), 'success')
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setSaving(false)
    }
  }

  function updateField(field: TaskConfigField, value: TaskConfigValue) {
    setConfig((current) => ({ ...current, [field.key]: value }))
  }

  return (
    <article className={cn('account-task-card', !enabled && 'is-off')}>
      <div className="account-task-head">
        <TaskVisual taskId={meta.id} accent={meta.accent} />
        <div className="account-task-copy">
          <div className="account-task-title">
            <h3>{meta.name}</h3>
            <span className="task-category">{meta.category}</span>
            {meta.liveSupport !== 'full' ? (
              <span className="task-live-note">
                {meta.liveSupport === 'partial' ? t('部分支持') : t('未适配')}
              </span>
            ) : null}
          </div>
          <p>{meta.short}</p>
          {meta.liveSupport !== 'full' && meta.liveNote ? (
            <p className="task-live-warning">{meta.liveNote}</p>
          ) : null}
        </div>
        <Switch
          label={t('{action} {name}', { action: t(enabled ? '停用' : '启用'), name: meta.name })}
          checked={enabled}
          onChange={(next) => void handleToggle(next)}
          disabled={toggling}
        />
      </div>

      {enabled && hasFields ? (
        <div className="account-task-config">
          <div className="config-grid">
            {meta.configFields.map((field) => {
              const value = config[field.key] ?? field.defaultValue
              const inputId = `task-${meta.id}-${field.key}`
              if (field.type === 'boolean') {
                return (
                  <label key={field.key} className="config-check">
                    <input
                      type="checkbox"
                      className="checkbox"
                      checked={Boolean(value)}
                      onChange={(event) => updateField(field, event.target.checked)}
                    />
                    <span>
                      <strong>{field.label}</strong>
                      {field.help ? <small>{field.help}</small> : null}
                    </span>
                  </label>
                )
              }
              return (
                <Field
                  key={field.key}
                  label={field.label}
                  htmlFor={inputId}
                  hint={field.help}
                  className={field.type === 'number' ? 'config-number-field' : undefined}
                >
                  <div className="input-with-suffix">
                    {field.type === 'number' ? (
                      <Input
                        id={inputId}
                        type="number"
                        inputMode="numeric"
                        value={typeof value === 'number' ? value : Number(value) || 0}
                        min={field.min}
                        max={field.max}
                        step={1}
                        onChange={(event) => {
                          const parsed = Number(event.target.value)
                          updateField(field, Number.isFinite(parsed) ? parsed : 0)
                        }}
                      />
                    ) : (
                      <Input
                        id={inputId}
                        value={typeof value === 'string' ? value : ''}
                        placeholder={field.placeholder}
                        onChange={(event) => updateField(field, event.target.value)}
                      />
                    )}
                    {field.suffix ? <span>{field.suffix}</span> : null}
                  </div>
                </Field>
              )
            })}
          </div>
          <div className="config-save-row">
            <span className="muted-text">
              {dirty
                ? t('有尚未保存的修改')
                : t('配置会在下一轮运行生效 · 完成日期按 {timezone} 计算', { timezone: accountTimezone })}
            </span>
            <Button
              size="sm"
              variant="primary"
              icon={dirty ? <Save size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
              disabled={!dirty}
              loading={saving}
              onClick={() => void handleSave()}
            >
              {t('保存配置')}
            </Button>
          </div>
        </div>
      ) : null}
    </article>
  )
}
