import { useEffect, useId, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { NotificationChannelDto, NotificationEvent, NotificationType } from '@rewards-console/contracts'
import { api, getErrorMessage } from '../lib/api'
import {
  NOTIFICATION_EVENT_OPTIONS,
  NOTIFICATION_FIELDS,
  NOTIFICATION_TYPE_OPTIONS,
} from '../lib/constants'
import { useI18n } from '../i18n'
import { Button, Callout, Field, Input, Modal, Select } from './ui'
import { useToast } from './Toast'

interface NotificationDialogProps {
  open: boolean
  onClose: () => void
  channel?: NotificationChannelDto | null
  onSaved?: (channel: NotificationChannelDto) => void
}

export function NotificationDialog({ open, onClose, channel, onSaved }: NotificationDialogProps) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const formId = useId()
  const editing = Boolean(channel)
  const { t } = useI18n()

  const [name, setName] = useState('')
  const [type, setType] = useState<NotificationType>('webhook')
  const [enabled, setEnabled] = useState(true)
  const [events, setEvents] = useState<Set<NotificationEvent>>(new Set())
  const [values, setValues] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setType(channel?.type ?? 'webhook')
    setName(channel?.name ?? '')
    setEnabled(channel?.enabled ?? true)
    setEvents(
      new Set<NotificationEvent>(
        channel?.events ?? ['run.partial', 'run.failed', 'run.needs_human'],
      ),
    )
    setValues({})
    setError(null)
    setBusy(false)
  }, [open, channel?.id])

  const fields = NOTIFICATION_FIELDS[type] ?? []
  const typeChanged = Boolean(editing && channel && type !== channel.type)
  const requireFields = !editing || typeChanged
  const typeOption = NOTIFICATION_TYPE_OPTIONS.find((option) => option.value === type)

  function closeDialog() {
  // 不要把关闭后的对话框 DOM 中残留已保存的令牌或 Webhook 地址。
    setValues({})
    onClose()
  }

  function toggleEvent(value: NotificationEvent) {
    setEvents((current) => {
      const next = new Set(current)
      if (next.has(value)) next.delete(value)
      else next.add(value)
      return next
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const config: Record<string, string> = {}
    for (const field of fields) {
      const value = (values[field.key] ?? '').trim()
      if (value !== '') config[field.key] = value
      else if (requireFields && !field.optional) {
        setError(t('请填写「{label}」。', { label: t(field.label) }))
        return
      }
    }
    setBusy(true)
    setError(null)
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        type,
        enabled,
        events: [...events],
      }
      if (requireFields) payload.config = config
      else if (Object.keys(config).length > 0) payload.config = config

      const saved = editing && channel
        ? await api.patch<NotificationChannelDto>(`/api/notifications/${channel.id}`, payload)
        : await api.post<NotificationChannelDto>('/api/notifications', payload)
      await queryClient.invalidateQueries({ queryKey: ['notifications'] })
      toast.push(editing ? t('通知渠道已更新') : t('通知渠道已添加'), 'success')
      setValues({})
      onSaved?.(saved)
      onClose()
    } catch (caught) {
      setError(getErrorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={closeDialog}
      title={editing ? t('编辑通知渠道') : t('添加通知渠道')}
      description={t('运行结束、失败或需要人工处理时，把结果发到你指定的地方。')}
      size="lg"
      dismissible={!busy}
      footer={
        <>
          <Button onClick={closeDialog} disabled={busy}>
            {t('取消')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            {editing ? t('保存修改') : t('添加渠道')}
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
        {editing ? (
          <Callout tone="neutral">
            <p>
              {typeChanged
                ? t('正在更换渠道类型，请重新填写新类型的全部配置；旧配置不会被沿用。')
                : t('出于安全考虑，已保存的配置不会在页面中回显。留空表示保持原值。')}
            </p>
          </Callout>
        ) : null}
        <div className="form-grid cols-2">
          <Field label={t('渠道名称')} htmlFor="notification-name">
            <Input
              id="notification-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('例如：我的微信通知')}
              maxLength={60}
              autoFocus
              required
            />
          </Field>
          <Field label={t('渠道类型')} htmlFor="notification-type">
            <Select
              id="notification-type"
              value={type}
              onChange={(event) => {
                setType(event.target.value as NotificationType)
                setValues({})
              }}
            >
              {NOTIFICATION_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.label)} · {t(option.description)}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="dialog-section">
          <div className="section-line">
            <div>
              <h3>{t('渠道配置')}</h3>
              <p>{typeOption ? t(typeOption.description) : null}</p>
            </div>
          </div>
          <div className="form-grid cols-2">
            {fields.map((field) => (
              <Field
                key={field.key}
                label={t(field.label)}
                htmlFor={`notification-field-${field.key}`}
                hint={field.hint ? t(field.hint) : editing ? t('已保存，留空表示不修改。') : undefined}
              >
                <Input
                  id={`notification-field-${field.key}`}
                  type={field.secret ? 'password' : 'text'}
                  value={values[field.key] ?? ''}
                  onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                  placeholder={
                    requireFields
                      ? t(field.placeholder)
                      : field.optional
                        ? t('可选，留空保持不变')
                        : t('留空保持不变')
                  }
                  autoComplete="off"
                  spellCheck={false}
                  required={requireFields && !field.optional}
                />
              </Field>
            ))}
          </div>
        </div>

        <div className="dialog-section">
          <div className="section-line">
            <div>
              <h3>{t('在什么时候通知')}</h3>
              <p>{t('只勾选你关心的结果。取消全部勾选后，渠道只能用于手动测试。')}</p>
            </div>
          </div>
          <div className="event-choice-grid" role="group" aria-label={t('通知触发事件')}>
            {NOTIFICATION_EVENT_OPTIONS.map((option) => (
              <label key={option.value} className="event-choice">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={events.has(option.value)}
                  onChange={() => toggleEvent(option.value)}
                />
                <span>
                  <strong>{t(option.label)}</strong>
                  <small>{t(option.description)}</small>
                </span>
              </label>
            ))}
          </div>
        </div>

        <label className="check-row">
          <input type="checkbox" className="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          <span>
            <strong>{t('启用这个渠道')}</strong>
            <small>{t('停用后仍然可以点击「发送测试」，但不会收到运行事件。')}</small>
          </span>
        </label>
      </form>
    </Modal>
  )
}
