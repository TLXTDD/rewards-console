import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import type { AccountDto, RunBatchResult, RunDto, TaskCatalogItem } from '@rewards-console/contracts'
import { Play, RotateCcw } from 'lucide-react'
import { api, getErrorMessage } from '../lib/api'
import { useI18n } from '../i18n'
import { Button, Callout, Field, Modal, Spinner } from './ui'
import { Avatar, SessionBadge } from './status'
import { TaskGlyph } from './taskVisuals'
import { useToast } from './Toast'

interface RunDialogContextValue {
  openRun: (accountIds?: string[]) => void
}

const RunDialogContext = createContext<RunDialogContextValue | null>(null)

export function useRunDialog(): RunDialogContextValue {
  const { t } = useI18n()
  const context = useContext(RunDialogContext)
  if (!context) throw new Error(t('useRunDialog 必须在 RunDialogProvider 内部使用'))
  return context
}

interface FailureItem {
  accountId: string
  name: string
  message: string
}

export function RunDialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [presetAccountIds, setPresetAccountIds] = useState<string[] | undefined>(undefined)

  return (
    <RunDialogContext.Provider
      value={{
        openRun: (accountIds) => {
          setPresetAccountIds(accountIds)
          setOpen(true)
        },
      }}
    >
      {children}
      <RunDialog
        open={open}
        presetAccountIds={presetAccountIds}
        onClose={() => {
          setOpen(false)
        }}
      />
    </RunDialogContext.Provider>
  )
}

function RunDialog({
  open,
  presetAccountIds,
  onClose,
}: {
  open: boolean
  presetAccountIds?: string[]
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const formId = useId()
  const initialized = useRef(false)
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
  const [selectedAccounts, setSelectedAccounts] = useState<Set<string>>(new Set())
  const [selectedTasks, setSelectedTasks] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [queuedCount, setQueuedCount] = useState<number | null>(null)
  const [failures, setFailures] = useState<FailureItem[]>([])

  const accounts = useMemo(
    () => (accountsQuery.data ?? []).filter((account) => account.enabled),
    [accountsQuery.data],
  )
  const connectedAccounts = useMemo(
    () => accounts.filter((account) => account.sessionState === 'connected'),
    [accounts],
  )

  useEffect(() => {
    if (!open) {
      initialized.current = false
      return
    }
    if (initialized.current) return
    if (!accountsQuery.data) return
    initialized.current = true
    const enabled = accountsQuery.data.filter((account) => account.enabled)
    const connected = enabled.filter((account) => account.sessionState === 'connected')
  // 在已启用账号中尊重账号详情页传入的明确预选。账号缓存可能在连接动作后
  // 仍在重新拉取；如果这里额外要求 `connected`，就会悄悄丢掉用户刚点击
  // 「立即运行」的那个账号，并回退成所有已连接账号。
    const preset = presetAccountIds?.filter((id) => enabled.some((account) => account.id === id)) ?? []
    const initial = preset.length > 0 ? preset : connected.map((account) => account.id)
    setSelectedAccounts(new Set(initial))
    setSelectedTasks(new Set())
    setBusy(false)
    setError(null)
    setQueuedCount(null)
    setFailures([])
  }, [open, accountsQuery.data, presetAccountIds])

  useEffect(() => {
    if (!open) return
    setError(null)
  }, [open])

  const selectedAccountIds = accounts.filter((account) => selectedAccounts.has(account.id)).map((account) => account.id)
  const selectedTaskIds = (tasksQuery.data ?? []).filter((task) => selectedTasks.has(task.id)).map((task) => task.id)

  function toggleAccount(id: string, checked: boolean) {
    setSelectedAccounts((current) => {
      const next = new Set(current)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  function toggleTask(id: string, checked: boolean) {
    setSelectedTasks((current) => {
      const next = new Set(current)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (selectedAccountIds.length === 0) {
      setError(t('请至少选择一个已连接的账号。'))
      return
    }
    setBusy(true)
    setError(null)
    setQueuedCount(null)
    setFailures([])
    const queued: string[] = []
    const failed: FailureItem[] = []
    if (selectedAccountIds.length === 1) {
      const accountId = selectedAccountIds[0]!
      const account = accounts.find((candidate) => candidate.id === accountId)
      try {
        await api.post<RunDto>('/api/runs', {
          accountId,
          ...(selectedTaskIds.length > 0 ? { taskIds: selectedTaskIds } : {}),
        })
        queued.push(accountId)
      } catch (caught) {
        failed.push({
          accountId,
          name: account?.name ?? t('未知账号'),
          message: getErrorMessage(caught),
        })
      }
    } else {
      // 多账号一次提交共享一个批次：服务端等全部账号结束后只发一条合并通知。
      try {
        const result = await api.post<RunBatchResult>('/api/runs/batch', {
          accountIds: selectedAccountIds,
          ...(selectedTaskIds.length > 0 ? { taskIds: selectedTaskIds } : {}),
        })
        for (const run of result.runs) queued.push(run.accountId)
        for (const failure of result.failures) {
          failed.push({
            accountId: failure.accountId,
            name: accounts.find((candidate) => candidate.id === failure.accountId)?.name ?? t('未知账号'),
            message: failure.message,
          })
        }
      } catch (caught) {
        for (const accountId of selectedAccountIds) {
          failed.push({
            accountId,
            name: accounts.find((candidate) => candidate.id === accountId)?.name ?? t('未知账号'),
            message: getErrorMessage(caught),
          })
        }
      }
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['runs'] }),
      queryClient.invalidateQueries({ queryKey: ['overview'] }),
      queryClient.invalidateQueries({ queryKey: ['accounts'] }),
      queryClient.invalidateQueries({ queryKey: ['points'] }),
    ])
    setBusy(false)
    setQueuedCount(queued.length)
    setFailures(failed)
    if (failed.length > 0 && queued.length === 0) {
      setError(t('没有账号提交成功，请查看下面的原因。'))
    }
    if (failed.length === 0) {
      toast.push(
        queued.length > 1
          ? t('已提交 {count} 个账号，全部结束后会合并发送一条通知', { count: queued.length })
          : queued.length > 0
            ? t('已提交 1 个运行')
            : t('没有提交运行'),
        'success',
      )
      onClose()
      return
    }
    setSelectedAccounts(new Set(failed.map((item) => item.accountId)))
  }

  const loading = accountsQuery.isLoading || tasksQuery.isLoading
  const queryError = accountsQuery.error ?? tasksQuery.error
  const taskList = tasksQuery.data ?? []

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('立即运行')}
      description={t('选择一个或多个账号，马上开始一轮任务。每次运行都会写入历史记录。')}
      size="lg"
      dismissible={!busy}
      footer={
        queuedCount !== null && queuedCount > 0 && failures.length > 0 ? (
          <>
            <Button onClick={onClose} disabled={busy}>
              {t('关闭')}
            </Button>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              icon={<Play size={15} />}
              loading={busy}
              disabled={loading || selectedAccountIds.length === 0}
            >
              {t('重新运行 {count} 个账号', { count: selectedAccountIds.length })}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose} disabled={busy}>
              {t('取消')}
            </Button>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              icon={<Play size={15} />}
              loading={busy}
              disabled={loading || selectedAccountIds.length === 0}
            >
              {selectedAccountIds.length > 0
                ? t('运行 {count} 个账号', { count: selectedAccountIds.length })
                : t('运行')}
            </Button>
          </>
        )
      }
    >
      {loading ? (
        <div className="dialog-loading">
          <Spinner size={20} />
          <span>{t('正在读取账号与任务…')}</span>
        </div>
      ) : queryError ? (
        <Callout tone="danger">
          <strong>{t('无法准备运行')}</strong>
          <p>{getErrorMessage(queryError)}</p>
        </Callout>
      ) : (
        <form id={formId} className="form-stack" onSubmit={handleSubmit}>
          {error ? (
            <Callout tone="danger">
              <strong>{t('没有提交成功')}</strong>
              <p>{error}</p>
            </Callout>
          ) : null}
          {queuedCount !== null && queuedCount > 0 ? (
            <Callout tone="success">
              <strong>{t('已提交 {count} 个运行', { count: queuedCount })}</strong>
              <p>
                {failures.length > 0
                  ? t('其余 {count} 个账号没有提交成功，已在下方列出。可以选择「重新运行」再试一次。', {
                      count: failures.length,
                    })
                  : t('这次提交的账号都已进入队列。')}
              </p>
            </Callout>
          ) : null}
          {failures.length > 0 ? (
            <ul className="failure-list">
              {failures.map((item) => (
                <li key={item.accountId}>
                  <strong>{item.name}</strong>
                  <span>{item.message}</span>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="dialog-section">
            <div className="section-line">
              <div>
                <h3>{t('选择账号')}</h3>
                <p>{t('仅已连接的账号可以立即运行；待登录或需人工处理的账号请先到账号页处理。')}</p>
              </div>
              {connectedAccounts.length > 0 ? (
                <button
                  type="button"
                  className="text-link"
                  onClick={() => setSelectedAccounts(new Set(connectedAccounts.map((account) => account.id)))}
                >
                  {t('全选已连接')}
                </button>
              ) : null}
            </div>
            {accounts.length === 0 ? (
              <Callout tone="warning">
                <p>
                  {t('还没有账号。')}<Link to="/accounts" onClick={onClose} className="inline-link">{t('去添加账号')}</Link>
                </p>
              </Callout>
            ) : connectedAccounts.length === 0 ? (
              <Callout tone="warning">
                <p>
                  {t('还没有已连接的账号。')}<Link to="/accounts" onClick={onClose} className="inline-link">{t('去账号页完成连接')}</Link>
                </p>
              </Callout>
            ) : null}
            {accounts.length > 0 ? (
              <div className="check-list" role="group" aria-label={t('选择要运行的账号')}>
                {accounts.map((account) => {
                  const connected = account.sessionState === 'connected'
                  return (
                    <label key={account.id} className={`check-card ${connected ? '' : 'is-disabled'}`}>
                      <input
                        type="checkbox"
                        className="checkbox"
                        checked={selectedAccounts.has(account.id)}
                        disabled={!connected || busy}
                        onChange={(event) => toggleAccount(account.id, event.target.checked)}
                      />
                      <Avatar name={account.name} size="sm" />
                      <span className="check-card-copy">
                        <strong>{account.name}</strong>
                        <small>{account.email} · {t('{count} 个任务已启用', { count: account.enabledTaskCount })}</small>
                      </span>
                      <SessionBadge state={account.sessionState} />
                    </label>
                  )
                })}
              </div>
            ) : null}
          </div>

          <div className="dialog-section">
            <div className="section-line">
              <div>
                <h3>{t('指定任务（可选）')}</h3>
                <p>{t('不勾选时，每个账号会执行自己启用的任务；勾选后，选中账号都执行这些任务。')}</p>
              </div>
            </div>
            <div className="task-choice-grid">
              {taskList.map((task) => (
                <label key={task.id} className="task-choice">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={selectedTasks.has(task.id)}
                    disabled={busy}
                    onChange={(event) => toggleTask(task.id, event.target.checked)}
                  />
                  <span className="task-choice-icon">
                    <TaskGlyph taskId={task.id} size={16} />
                  </span>
                  <span>
                    <strong>{task.name}</strong>
                    <small>{task.short}</small>
                  </span>
                </label>
              ))}
            </div>
            {selectedTasks.size > 0 ? (
              <button
                type="button"
                className="text-link"
                onClick={() => setSelectedTasks(new Set())}
              >
                <RotateCcw size={13} aria-hidden="true" /> {t('改回使用账号各自启用的任务')}
              </button>
            ) : null}
          </div>
        </form>
      )}
    </Modal>
  )
}
