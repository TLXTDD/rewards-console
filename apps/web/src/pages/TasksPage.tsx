import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Save, Settings2, Users } from 'lucide-react'
import type {
  AccountDto,
  AccountTaskSetting,
  TaskCatalogItem,
  TaskConfig,
  TaskConfigField,
  TaskConfigValue,
} from '@rewards-console/contracts'
import { Avatar } from '../components/status'
import { LiveSupportBadge, TaskVisual } from '../components/taskVisuals'
import { useToast } from '../components/Toast'
import {
  Button,
  Callout,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Pill,
  Switch,
} from '../components/ui'
import { api, getErrorMessage } from '../lib/api'
import { cn } from '../lib/cn'
import { useI18n } from '../i18n'

function summaryOfTask(
  task: TaskCatalogItem,
  t: (source: string, vars?: Record<string, string | number>) => string,
  language: string,
): string {
  if (task.configFields.length === 0) return t('无需额外配置')
  return task.configFields
    .map((field) => {
      const value = task.defaultConfig[field.key] ?? field.defaultValue
      if (field.type === 'boolean') {
        return t(value ? '{label} 开' : '{label} 关', { label: field.label })
      }
      if (language === 'zh-CN') return `${field.label} ${value}${field.suffix ?? ''}`
      // 英文单位后缀（searches）不直接粘在数字后面；数值型字段用「标签: 数值」更自然，也避免 1searches。
      return field.type === 'number'
        ? `${field.label}: ${value}`
        : `${field.label}: ${value}${field.suffix ? ` ${field.suffix}` : ''}`
    })
    .join(' · ')
}

export function TasksPage() {
  const { t, language } = useI18n()
  const [drawerTaskId, setDrawerTaskId] = useState<string | null>(null)
  const tasksQuery = useQuery({
    queryKey: ['tasks'],
    queryFn: () => api.get<{ tasks: TaskCatalogItem[] }>('/api/tasks').then((body) => body.tasks),
  })
  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountDto[]>('/api/accounts'),
  })

  const tasks = tasksQuery.data ?? []
  const accounts = accountsQuery.data ?? []
  const drawerTask = tasks.find((task) => task.id === drawerTaskId) ?? null

  if (tasksQuery.isLoading) {
    return (
      <div className="page-stack">
        <PageHeader
          eyebrow={t('任务')}
          title={t('任务目录')}
          description={t('选择要执行的动作，再为每个账号单独打开或调整参数。')}
        />
        <div className="card">
          <LoadingBlock lines={5} />
        </div>
      </div>
    )
  }

  if (tasksQuery.isError) {
    return (
      <div className="page-stack">
        <PageHeader
          eyebrow={t('任务')}
          title={t('任务目录')}
          description={t('选择要执行的动作，再为每个账号单独打开或调整参数。')}
        />
        <ErrorState message={getErrorMessage(tasksQuery.error)} onRetry={() => void tasksQuery.refetch()} />
      </div>
    )
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow={t('任务')}
        title={t('任务目录')}
        description={t('选择要执行的动作，再为每个账号单独打开或调整参数。每个账号的开关与配置互不影响。')}
      />

      {accounts.length === 0 ? (
        <Callout tone="neutral">
          <p>
            {t('还没有账号可以配置任务。先到')}
            <Link to="/accounts" className="inline-link">
              {t('账号页')}
            </Link>
            {t('添加账号。')}
          </p>
        </Callout>
      ) : null}

      <div className="task-cards">
        {tasks.map((task) => {
          const enabledCount = task.accountSettings.filter((setting) => setting.enabled).length
          return (
            <article className="task-card card" key={task.id}>
              <div className="task-card-head">
                <TaskVisual taskId={task.id} accent={task.accent} size="lg" />
                <div className="task-card-copy">
                  <div className="task-card-kicker">
                    <span>{task.category}</span>
                    <span className="dot-sep" aria-hidden="true">·</span>
                    <span>{task.estimate}</span>
                  </div>
                  <h2>{task.name}</h2>
                  <p className="task-card-short">{task.short}</p>
                </div>
              </div>
              <p className="task-card-description">{task.description}</p>
              <div className="task-card-badges">
                <LiveSupportBadge support={task.liveSupport} />
                {task.configFields.length > 0 ? <Pill tone="neutral">{t('可按账号配置')}</Pill> : null}
              </div>
              <div className="task-card-config-preview">{summaryOfTask(task, t, language)}</div>
              <div className="task-card-foot">
                <span className="task-enabled-summary">
                  <Users size={15} aria-hidden="true" />
                  {t('{enabled} / {total} 个账号已启用', {
                    count: enabledCount,
                    enabled: enabledCount,
                    total: accounts.length,
                  })}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Settings2 size={15} aria-hidden="true" />}
                  onClick={() => setDrawerTaskId(task.id)}
                >
                  {t('管理账号与配置')}
                </Button>
              </div>
            </article>
          )
        })}
      </div>

      <Modal
        open={Boolean(drawerTask)}
        onClose={() => setDrawerTaskId(null)}
        title={drawerTask ? t('管理「{name}」', { name: drawerTask.name }) : t('管理任务')}
        description={drawerTask?.description}
        size="lg"
        footer={<Button onClick={() => setDrawerTaskId(null)}>{t('完成')}</Button>}
      >
        {drawerTask ? (
          <div className="task-drawer">
            {drawerTask.liveSupport !== 'full' ? (
              <Callout tone="warning">
                <p>
                  {drawerTask.liveNote ?? t('这个任务的适配还不完整。')}
                </p>
              </Callout>
            ) : null}
            {accounts.length === 0 ? (
              <Callout tone="neutral">
                <p>
                  {t('还没有账号。')}
                  <Link to="/accounts" onClick={() => setDrawerTaskId(null)} className="inline-link">
                    {t('去添加账号')}
                  </Link>
                </p>
              </Callout>
            ) : (
              <div className="task-drawer-accounts">
                {accounts.map((account) => {
                  const setting = drawerTask.accountSettings.find((item) => item.accountId === account.id)
                  if (!setting) return null
                  return (
                    <TaskAccountSettingRow
                      key={account.id}
                      account={account}
                      task={drawerTask}
                      setting={setting}
                    />
                  )
                })}
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  )
}

function TaskAccountSettingRow({
  account,
  task,
  setting,
}: {
  account: AccountDto
  task: TaskCatalogItem
  setting: AccountTaskSetting
}) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const { t } = useI18n()
  const [enabled, setEnabled] = useState(setting.enabled)
  const [config, setConfig] = useState<TaskConfig>(setting.config)
  const [toggling, setToggling] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setEnabled(setting.enabled)
  }, [setting.enabled])

  useEffect(() => {
    setConfig(setting.config)
  }, [JSON.stringify(setting.config)])

  const dirty = JSON.stringify(config) !== JSON.stringify(setting.config)
  const hasFields = task.configFields.length > 0

  async function invalidate() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['tasks'] }),
      queryClient.invalidateQueries({ queryKey: ['accounts'] }),
      queryClient.invalidateQueries({ queryKey: ['overview'] }),
      queryClient.invalidateQueries({ queryKey: ['account', account.id] }),
    ])
  }

  async function handleToggle(next: boolean) {
    if (toggling) return
    setEnabled(next)
    setToggling(true)
    try {
      await api.put(`/api/accounts/${account.id}/tasks/${task.id}`, { enabled: next })
      await invalidate()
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
      await api.put(`/api/accounts/${account.id}/tasks/${task.id}`, { config })
      await invalidate()
      toast.push(t('「{name}」的配置已保存', { name: task.name }), 'success')
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setSaving(false)
    }
  }

  function setField(field: TaskConfigField, value: TaskConfigValue) {
    setConfig((current) => ({ ...current, [field.key]: value }))
  }

  return (
    <section className={cn('task-drawer-account', !enabled && 'is-off')}>
      <div className="task-drawer-account-head">
        <Avatar name={account.name} size="sm" />
        <div>
          <strong>{account.name}</strong>
          <small>{account.email}</small>
        </div>
        <Switch
          label={t('{action} {account} 的{task}', {
            action: t(enabled ? '停用' : '启用'),
            account: account.name,
            task: task.name,
          })}
          checked={enabled}
          onChange={(next) => void handleToggle(next)}
          disabled={toggling}
        />
      </div>
      {enabled && hasFields ? (
        <div className="task-drawer-config">
          <div className="config-grid">
            {task.configFields.map((field) => {
              const value = config[field.key] ?? field.defaultValue
              const inputId = `drawer-${task.id}-${account.id}-${field.key}`
              if (field.type === 'boolean') {
                return (
                  <label key={field.key} className="config-check">
                    <input
                      type="checkbox"
                      className="checkbox"
                      checked={Boolean(value)}
                      onChange={(event) => setField(field, event.target.checked)}
                    />
                    <span>
                      <strong>{field.label}</strong>
                      {field.help ? <small>{field.help}</small> : null}
                    </span>
                  </label>
                )
              }
              return (
                <Field key={field.key} label={field.label} htmlFor={inputId} hint={field.help}>
                  <div className="input-with-suffix">
                    <Input
                      id={inputId}
                      type={field.type === 'number' ? 'number' : 'text'}
                      value={field.type === 'number' ? (typeof value === 'number' ? value : Number(value) || 0) : String(value ?? '')}
                      min={field.min}
                      max={field.max}
                      step={field.type === 'number' ? 1 : undefined}
                      onChange={(event) =>
                        setField(
                          field,
                          field.type === 'number'
                            ? Number.isFinite(Number(event.target.value))
                              ? Number(event.target.value)
                              : 0
                            : event.target.value,
                        )
                      }
                    />
                    {field.suffix ? <span>{field.suffix}</span> : null}
                  </div>
                </Field>
              )
            })}
          </div>
          <div className="config-save-row">
            <span className="muted-text">{dirty ? t('有尚未保存的修改') : t('仅影响这个账号')}</span>
            <Button
              size="sm"
              variant="secondary"
              icon={dirty ? <Save size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
              disabled={!dirty}
              loading={saving}
              onClick={() => void handleSave()}
            >
              {t('保存配置')}
            </Button>
          </div>
        </div>
      ) : enabled && !hasFields ? (
        <p className="task-drawer-no-config">{t('这个任务没有可调参数。')}</p>
      ) : (
        <p className="task-drawer-no-config">{t('已关闭。开启后这个账号才会执行它。')}</p>
      )}
    </section>
  )
}
