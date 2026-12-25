import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, ListChecks, Pencil, Plus, Timer, Trash2, Users, Zap } from 'lucide-react'
import type { AccountDto, ScheduleDto, SettingsDto, TaskCatalogItem } from '@rewards-console/contracts'
import { ScheduleDialog } from '../components/ScheduleDialog'
import { useToast } from '../components/Toast'
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingBlock,
  PageHeader,
  Pill,
  Switch,
} from '../components/ui'
import { api, getErrorMessage } from '../lib/api'
import { describeCron, formatDateTime, formatRelative } from '../lib/format'
import { useI18n } from '../i18n'

export function SchedulesPage() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const { t, language } = useI18n()
  const listSeparator = language === 'en-US' ? ', ' : '、'
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ScheduleDto | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ScheduleDto | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [triggeringId, setTriggeringId] = useState<string | null>(null)

  const schedulesQuery = useQuery({
    queryKey: ['schedules'],
    queryFn: () => api.get<ScheduleDto[]>('/api/schedules'),
    refetchInterval: 30_000,
  })
  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountDto[]>('/api/accounts'),
  })
  const tasksQuery = useQuery({
    queryKey: ['tasks'],
    queryFn: () => api.get<{ tasks: TaskCatalogItem[] }>('/api/tasks').then((body) => body.tasks),
  })
  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<SettingsDto>('/api/settings'),
  })

  const schedules = schedulesQuery.data ?? []
  const accounts = accountsQuery.data ?? []
  const tasks = tasksQuery.data ?? []

  function openCreate() {
    setEditing(null)
    setDialogOpen(true)
  }

  function openEdit(schedule: ScheduleDto) {
    setEditing(schedule)
    setDialogOpen(true)
  }

  async function invalidateAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['schedules'] }),
      queryClient.invalidateQueries({ queryKey: ['overview'] }),
      queryClient.invalidateQueries({ queryKey: ['runs'] }),
      queryClient.invalidateQueries({ queryKey: ['accounts'] }),
    ])
  }

  async function handleToggle(schedule: ScheduleDto) {
    if (togglingId) return
    setTogglingId(schedule.id)
    try {
      await api.patch<ScheduleDto>(`/api/schedules/${schedule.id}`, { enabled: !schedule.enabled })
      await invalidateAll()
      toast.push(
        schedule.enabled
          ? t('已停用「{name}」', { name: schedule.name })
          : t('已启用「{name}」', { name: schedule.name }),
        'success',
      )
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setTogglingId(null)
    }
  }

  async function handleTrigger(schedule: ScheduleDto) {
    if (triggeringId) return
    setTriggeringId(schedule.id)
    try {
      const result = await api.post<{ queued: number; skipped: number }>(`/api/schedules/${schedule.id}/trigger`)
      if (result.queued > 0) {
        const queuedText = t('已为 {count} 个账号排队运行', { count: result.queued })
        toast.push(
          result.skipped > 0
            ? `${queuedText}${t('，跳过 {count} 个', { count: result.skipped })}`
            : queuedText,
          'success',
        )
      } else {
        toast.push(
          t('没有账号被排队（跳过 {count} 个）。可能是账号未连接、已停用或正在运行。', {
            count: result.skipped,
          }),
          'info',
        )
      }
      await invalidateAll()
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setTriggeringId(null)
    }
  }

  async function handleDelete() {
    if (!deleteTarget || deleteBusy) return
    setDeleteBusy(true)
    try {
      await api.delete(`/api/schedules/${deleteTarget.id}`)
      toast.push(t('计划已删除'), 'success')
      setDeleteTarget(null)
      await invalidateAll()
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setDeleteBusy(false)
    }
  }

  const header = (
    <PageHeader
      eyebrow={t('自动运行')}
      title={t('计划')}
      description={t(
        '用 cron、时区和随机错峰窗口安排自动运行。到点后每个已连接或可自动重新登录的启用账号会在窗口内各自触发，避免同时完成。',
      )}
      actions={
        <Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={openCreate}>
          {t('新建计划')}
        </Button>
      }
    />
  )

  if (schedulesQuery.isLoading) {
    return (
      <div className="page-stack">
        {header}
        <div className="card">
          <LoadingBlock lines={5} />
        </div>
      </div>
    )
  }

  if (schedulesQuery.isError) {
    return (
      <div className="page-stack">
        {header}
        <ErrorState message={getErrorMessage(schedulesQuery.error)} onRetry={() => void schedulesQuery.refetch()} />
      </div>
    )
  }

  return (
    <div className="page-stack">
      {header}
      {schedules.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<CalendarClock size={26} aria-hidden="true" />}
            title={t('没有计划，先手动运行吧')}
            description={t(
              '你可以创建一个计划，例如每天早上 08:00 给所有可执行的账号安排一轮任务，并让各账号在随机窗口内错开执行；在那之前，也可以随时在右上角点「立即运行」。',
            )}
            action={
              <Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={openCreate}>
                {t('新建第一个计划')}
              </Button>
            }
          />
        </div>
      ) : (
        <div className="schedule-cards">
          {schedules.map((schedule) => {
            const randomWindow = schedule.randomWindowMinutes ?? 0
            const accountLabel =
              schedule.accountIds.length === 0
                ? t('全部启用的目标账号')
                : schedule.accountIds
                    .map((id) => accounts.find((account) => account.id === id)?.name ?? t('已删除账号'))
                    .join(listSeparator)
            const taskLabel =
              schedule.taskIds.length === 0
                ? t('各账号已启用的任务')
                : schedule.taskIds
                    .map((id) => tasks.find((task) => task.id === id)?.name ?? id)
                    .join(listSeparator)
            const nextLabel =
              schedule.enabled && schedule.nextRunAt
                ? formatDateTime(schedule.nextRunAt, { timeZone: schedule.timezone, seconds: randomWindow > 0 })
                : schedule.enabled
                  ? t('未安排')
                  : t('已停用')
            return (
              <article className="card schedule-card" key={schedule.id}>
                <div className="schedule-card-main">
                  <span className="schedule-icon">
                    <CalendarClock size={22} aria-hidden="true" />
                  </span>
                  <div className="schedule-copy">
                    <div className="schedule-title-row">
                      <h2>{schedule.name}</h2>
                      <Pill tone={schedule.enabled ? 'success' : 'muted'}>
                        {schedule.enabled ? t('已启用') : t('已停用')}
                      </Pill>
                    </div>
                    <p className="schedule-human">
                      {describeCron(schedule.cronExpr)} <code>{schedule.cronExpr}</code>
                      <span className="schedule-tz">{schedule.timezone}</span>
                      <span className="schedule-window">
                        <Timer size={12} aria-hidden="true" />
                        {randomWindow > 0
                          ? t('错峰 {minutes} 分钟', { minutes: randomWindow })
                          : t('同时触发')}
                      </span>
                    </p>
                    <div className="schedule-meta">
                      <span>
                        <Users size={14} aria-hidden="true" /> {accountLabel}
                      </span>
                      <span>
                        <ListChecks size={14} aria-hidden="true" /> {taskLabel}
                      </span>
                    </div>
                    {randomWindow > 0 ? (
                      <div className="schedule-account-times" aria-label={t('各账号下次运行时间')}>
                        <span className="schedule-account-times-label">{t('各账号下次运行')}</span>
                        {schedule.accountNextRuns.length > 0 ? (
                          schedule.accountNextRuns.map((item) => {
                            const account = accounts.find((candidate) => candidate.id === item.accountId)
                            return (
                              <span key={item.accountId} className="schedule-account-time">
                                <strong>{account?.name ?? t('已删除账号')}</strong>
                                <time dateTime={item.runAt}>
                                  {formatDateTime(item.runAt, { timeZone: schedule.timezone, seconds: true })}
                                </time>
                              </span>
                            )
                          })
                        ) : (
                          <span className="schedule-account-times-empty">{t('暂无可执行的账号')}</span>
                        )}
                      </div>
                    ) : null}
                  </div>
                  <div className="schedule-switch">
                    <Switch
                      label={t('{action}计划 {name}', {
                        action: t(schedule.enabled ? '停用' : '启用'),
                        name: schedule.name,
                      })}
                      checked={schedule.enabled}
                      onChange={() => void handleToggle(schedule)}
                      disabled={togglingId === schedule.id}
                    />
                  </div>
                </div>
                <div className="schedule-card-foot">
                  <div className="schedule-next">
                    <span>
                      {t('下次执行')}
                      {schedule.timezone ? ` · ${schedule.timezone}` : ''}
                    </span>
                    <strong>{nextLabel}</strong>
                    <small>
                      {schedule.lastRunAt
                        ? t('最近触发 {relative}', { relative: formatRelative(schedule.lastRunAt) })
                        : t('这个计划还没有触发过')}
                    </small>
                  </div>
                  <div className="schedule-actions">
                    <Button
                      size="sm"
                      variant="soft"
                      icon={<Zap size={14} aria-hidden="true" />}
                      loading={triggeringId === schedule.id}
                      onClick={() => void handleTrigger(schedule)}
                    >
                      {t('立即触发')}
                    </Button>
                    <IconButton
                      label={t('编辑计划 {name}', { name: schedule.name })}
                      onClick={() => openEdit(schedule)}
                    >
                      <Pencil size={16} aria-hidden="true" />
                    </IconButton>
                    <IconButton
                      label={t('删除计划 {name}', { name: schedule.name })}
                      variant="danger"
                      onClick={() => setDeleteTarget(schedule)}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </IconButton>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      <p className="page-note">
        {t(
          '计划按你设置的时区触发；浏览器里显示的时间会按同一个时区换算。即使计划已停用，也可以点「立即触发」手动运行一次。',
        )}
      </p>

      <ScheduleDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        schedule={editing}
        defaultTimezone={settingsQuery.data?.timezone ?? 'Asia/Shanghai'}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
        title={deleteTarget ? t('删除计划「{name}」？', { name: deleteTarget.name }) : t('删除计划？')}
        description={t('删除后不再自动触发。已经排队的运行和已有的运行记录不会受影响。')}
        confirmLabel={t('删除计划')}
        busy={deleteBusy}
      />
    </div>
  )
}
