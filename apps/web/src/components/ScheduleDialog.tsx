import { useEffect, useId, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AccountDto, ScheduleDto, TaskCatalogItem } from '@rewards-console/contracts'
import { api, getErrorMessage } from '../lib/api'
import { CRON_PRESETS, TIMEZONE_OPTIONS } from '../lib/constants'
import { describeCron, formatDateTime } from '../lib/format'
import { useI18n } from '../i18n'
import {
  Button,
  Callout,
  Field,
  Input,
  Modal,
  Select,
  Spinner,
} from './ui'
import { useToast } from './Toast'

interface ScheduleDialogProps {
  open: boolean
  onClose: () => void
  schedule?: ScheduleDto | null
  defaultTimezone: string
  onSaved?: (schedule: ScheduleDto) => void
}

export function ScheduleDialog({ open, onClose, schedule, defaultTimezone, onSaved }: ScheduleDialogProps) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const formId = useId()
  const editing = Boolean(schedule)
  const { t } = useI18n()

  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountDto[]>('/api/accounts'),
    enabled: open,
  })
  const tasksQuery = useQuery({
    queryKey: ['tasks'],
    queryFn: () => api.get<{ tasks: TaskCatalogItem[] }>('/api/tasks').then((body) => body.tasks),
    enabled: open,
  })

  const [name, setName] = useState('')
  const [preset, setPreset] = useState<string>('0 8 * * *')
  const [customCron, setCustomCron] = useState('0 8 * * *')
  const [timezone, setTimezone] = useState(defaultTimezone)
  const [randomWindow, setRandomWindow] = useState(30)
  const [enabled, setEnabled] = useState(true)
  const [accountIds, setAccountIds] = useState<Set<string>>(new Set())
  const [taskIds, setTaskIds] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    const expression = schedule?.cronExpr ?? '0 8 * * *'
    const matchingPreset = CRON_PRESETS.find((item) => item.expression === expression)
    setName(schedule?.name ?? '')
    setPreset(matchingPreset ? matchingPreset.expression : 'custom')
    setCustomCron(expression)
    setTimezone(schedule?.timezone ?? defaultTimezone)
    setRandomWindow(schedule?.randomWindowMinutes ?? 30)
    setEnabled(schedule?.enabled ?? true)
    setAccountIds(new Set(schedule?.accountIds ?? []))
    setTaskIds(new Set(schedule?.taskIds ?? []))
    setError(null)
    setBusy(false)
  }, [open, schedule?.id, defaultTimezone])

  const accounts = accountsQuery.data ?? []
  const tasks = tasksQuery.data ?? []
  const timezoneOptions = TIMEZONE_OPTIONS.includes(timezone) ? TIMEZONE_OPTIONS : [timezone, ...TIMEZONE_OPTIONS]
  const effectiveCron = preset === 'custom' ? customCron.trim() : preset
  const preview = describeCron(effectiveCron)

  function toggleAccount(id: string) {
    setAccountIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleTask(id: string) {
    setTaskIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (!effectiveCron) {
      setError(t('请填写 cron 表达式。'))
      return
    }
    if (!Number.isFinite(randomWindow) || randomWindow < 0 || randomWindow > 180) {
      setError(t('随机错峰窗口需要在 0–180 分钟之间。'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const payload = {
        name: name.trim(),
        cronExpr: effectiveCron,
        timezone,
        enabled,
        randomWindowMinutes: randomWindow,
        accountIds: [...accountIds],
        taskIds: [...taskIds],
      }
      const saved = editing && schedule
        ? await api.patch<ScheduleDto>(`/api/schedules/${schedule.id}`, payload)
        : await api.post<ScheduleDto>('/api/schedules', payload)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['schedules'] }),
        queryClient.invalidateQueries({ queryKey: ['overview'] }),
      ])
      toast.push(editing ? t('计划已更新') : t('计划已创建'), 'success')
      onSaved?.(saved)
      onClose()
    } catch (caught) {
      setError(getErrorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  const loading = accountsQuery.isLoading || tasksQuery.isLoading

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? t('编辑计划') : t('新建计划')}
      description={t('计划会按设定的时区触发；到点后每个已连接或可自动重新登录的启用账号会在随机错峰窗口内各自触发，避免同时完成。')}
      size="lg"
      dismissible={!busy}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('取消')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={busy} disabled={loading}>
            {editing ? t('保存修改') : t('创建计划')}
          </Button>
        </>
      }
    >
      <form id={formId} className="form-stack" onSubmit={handleSubmit}>
        {error ? (
          <Callout tone="danger">
            <strong>{t('没有保存成功')}</strong>
            <p>{error}</p>
          </Callout>
        ) : null}
        {loading ? (
          <div className="dialog-loading">
            <Spinner size={20} /> {t('正在读取账号与任务…')}
          </div>
        ) : null}
        <div className="form-grid cols-2">
          <Field label={t('计划名称')} htmlFor="schedule-name">
            <Input
              id="schedule-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('例如：每日早晨巡航')}
              maxLength={60}
              autoFocus
              required
            />
          </Field>
          <Field label={t('时区')} htmlFor="schedule-timezone" hint={t('触发时间的时区，与显示时间无关。')}>
            <Select id="schedule-timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)}>
              {timezoneOptions.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="form-grid cols-2">
          <Field label={t('执行频率')} htmlFor="schedule-preset">
            <Select
              id="schedule-preset"
              value={preset}
              onChange={(event) => {
                const value = event.target.value
                setPreset(value)
                if (value !== 'custom') setCustomCron(value)
              }}
            >
              {CRON_PRESETS.map((item) => (
                <option key={item.expression} value={item.expression}>
                  {t(item.label)}
                </option>
              ))}
              <option value="custom">{t('自定义 cron')}</option>
            </Select>
          </Field>
          <Field
            label={t('cron 表达式')}
            htmlFor="schedule-cron"
            hint={
              preset === 'custom'
                ? t('标准 5 段 cron，或带秒的 6 段 cron。')
                : t('来自上面的预设，选择「自定义 cron」可直接编辑。')
            }
          >
            <Input
              id="schedule-cron"
              className="mono"
              value={effectiveCron}
              onChange={(event) => {
                setPreset('custom')
                setCustomCron(event.target.value)
              }}
              placeholder="0 8 * * *"
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
            />
          </Field>
        </div>
        <div className="cron-preview">
          <span>{t('时间预览')}</span>
          <strong>{effectiveCron ? preview : t('请输入 cron 表达式')}</strong>
          <small>{timezone}</small>
        </div>
        <div className="form-grid cols-2">
          <Field
            label={t('随机错峰窗口（分钟）')}
            htmlFor="schedule-random-window"
            hint={t('基准时间到点后，每个账号在这个窗口内随机错开执行；0 = 所有账号同时触发（不推荐）。')}
          >
            <Input
              id="schedule-random-window"
              type="number"
              min={0}
              max={180}
              step={1}
              value={Number.isFinite(randomWindow) ? randomWindow : 0}
              onChange={(event) => setRandomWindow(Number(event.target.value))}
            />
          </Field>
          <div className="cron-preview">
            <span>{t('错峰预览')}</span>
            <strong>
              {randomWindow > 0
                ? t('基准时间后 0–{minutes} 分钟内随机', { minutes: randomWindow })
                : t('所有账号在基准时间同时触发')}
            </strong>
            <small>
              {randomWindow > 0
                ? t('每个账号时间不同，实际时间以计划卡片为准')
                : t('推荐设置 30 分钟以上以降低同时触发的风险')}
            </small>
          </div>
        </div>
        <label className="check-row">
          <input type="checkbox" className="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          <span>
            <strong>{t('启用这个计划')}</strong>
            <small>{t('停用后保留配置，但不再按时间触发；仍然可以手动点「立即触发」。')}</small>
          </span>
        </label>

        <div className="dialog-section">
          <div className="section-line">
            <div>
              <h3>{t('目标账号')}</h3>
              <p>{t('不勾选 = 所有启用账号中当前已连接，或保存了密码并可自动重新登录的账号；其余账号会被跳过。')}</p>
            </div>
            {accountIds.size > 0 ? (
              <button type="button" className="text-link" onClick={() => setAccountIds(new Set())}>
                {t('改为全部账号')}
              </button>
            ) : null}
          </div>
          {accounts.length === 0 ? (
            <Callout tone="warning">
              <p>{t('还没有账号，创建计划后要到账号页添加账号才会实际执行。')}</p>
            </Callout>
          ) : (
            <div className="check-list compact" role="group" aria-label={t('目标账号')}>
              {accounts.map((account) => (
                <label key={account.id} className="check-card">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={accountIds.has(account.id)}
                    onChange={() => toggleAccount(account.id)}
                  />
                  <span className="check-card-copy">
                    <strong>{account.name}</strong>
                    <small>{account.email}</small>
                  </span>
                  {!account.enabled ? <span className="muted-note">{t('已停用')}</span> : null}
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="dialog-section">
          <div className="section-line">
            <div>
              <h3>{t('执行任务')}</h3>
              <p>{t('不勾选 = 每个账号执行自己启用的任务；勾选后按这里指定的任务执行。')}</p>
            </div>
            {taskIds.size > 0 ? (
              <button type="button" className="text-link" onClick={() => setTaskIds(new Set())}>
                {t('改为账号各自启用的任务')}
              </button>
            ) : null}
          </div>
          <div className="task-choice-grid">
            {tasks.map((task) => (
              <label key={task.id} className="task-choice">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={taskIds.has(task.id)}
                  onChange={() => toggleTask(task.id)}
                />
                <span>
                  <strong>{task.name}</strong>
                  <small>{task.short}</small>
                </span>
              </label>
            ))}
          </div>
        </div>
      </form>
    </Modal>
  )
}
