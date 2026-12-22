import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, BellRing, Mail, MessageCircle, Pencil, Plus, Send, Smartphone, Trash2, Webhook } from 'lucide-react'
import type { NotificationChannelDto, NotificationEvent, NotificationType } from '@rewards-console/contracts'
import { NotificationDialog } from '../components/NotificationDialog'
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
import { NOTIFICATION_EVENT_OPTIONS, NOTIFICATION_TYPE_OPTIONS } from '../lib/constants'
import { cn } from '../lib/cn'

const CHANNEL_LABEL: Record<NotificationType, string> = {
  webhook: 'Webhook',
  serverchan: 'Server酱',
  pushplus: 'PushPlus',
  wecom: '企业微信机器人',
  dingtalk: '钉钉机器人',
  feishu: '飞书机器人',
  bark: 'Bark',
  ntfy: 'ntfy',
  gotify: 'Gotify',
  pushdeer: 'PushDeer',
  telegram: 'Telegram',
  discord: 'Discord',
  slack: 'Slack',
  email: '邮件（SMTP）',
}

function ChannelGlyph({ type }: { type: NotificationType }) {
  if (type === 'webhook') return <Webhook size={20} aria-hidden="true" />
  if (type === 'email') return <Mail size={20} aria-hidden="true" />
  if (type === 'serverchan' || type === 'pushplus' || type === 'wecom' || type === 'dingtalk' || type === 'feishu') {
    return <MessageCircle size={20} aria-hidden="true" />
  }
  if (type === 'bark' || type === 'ntfy' || type === 'gotify' || type === 'pushdeer') {
    return <Smartphone size={20} aria-hidden="true" />
  }
  if (type === 'telegram' || type === 'discord' || type === 'slack') return <Send size={20} aria-hidden="true" />
  return <BellRing size={20} aria-hidden="true" />
}

function eventTone(event: NotificationEvent): 'success' | 'warning' | 'danger' | 'info' {
  if (event === 'run.succeeded') return 'success'
  if (event === 'run.failed') return 'danger'
  if (event === 'run.partial') return 'warning'
  return 'info'
}

export function NotificationsPage() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<NotificationChannelDto | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<NotificationChannelDto | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)

  const channelsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<NotificationChannelDto[]>('/api/notifications'),
    refetchInterval: 20_000,
  })

  const channels = channelsQuery.data ?? []

  function openCreate() {
    setEditing(null)
    setDialogOpen(true)
  }

  function openEdit(channel: NotificationChannelDto) {
    setEditing(channel)
    setDialogOpen(true)
  }

  async function handleToggle(channel: NotificationChannelDto) {
    if (togglingId) return
    setTogglingId(channel.id)
    try {
      await api.patch<NotificationChannelDto>(`/api/notifications/${channel.id}`, { enabled: !channel.enabled })
      await queryClient.invalidateQueries({ queryKey: ['notifications'] })
      toast.push(channel.enabled ? `已停用「${channel.name}」` : `已启用「${channel.name}」`, 'success')
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setTogglingId(null)
    }
  }

  async function handleTest(channel: NotificationChannelDto) {
    if (testingId) return
    setTestingId(channel.id)
    try {
      await api.post(`/api/notifications/${channel.id}/test`)
      toast.push(`已向「${channel.name}」发送测试通知`, 'success')
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setTestingId(null)
    }
  }

  async function handleDelete() {
    if (!deleteTarget || deleteBusy) return
    setDeleteBusy(true)
    try {
      await api.delete(`/api/notifications/${deleteTarget.id}`)
      toast.push('通知渠道已删除', 'success')
      setDeleteTarget(null)
      await queryClient.invalidateQueries({ queryKey: ['notifications'] })
    } catch (caught) {
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setDeleteBusy(false)
    }
  }

  const header = (
    <PageHeader
      eyebrow="通知"
      title="让它来告诉你结果"
      description="运行成功、部分完成、失败或需要你处理时，把结果发送到 Server酱、PushPlus、企业微信、钉钉、飞书、Bark、ntfy、Gotify、PushDeer、Telegram、Discord、Slack、邮件或 Webhook。配置只在服务端加密保存，页面不会回显密钥。"
      actions={
        <Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={openCreate}>
          添加通知渠道
        </Button>
      }
    />
  )

  if (channelsQuery.isLoading) {
    return (
      <div className="page-stack">
        {header}
        <div className="card">
          <LoadingBlock lines={5} />
        </div>
      </div>
    )
  }

  if (channelsQuery.isError) {
    return (
      <div className="page-stack">
        {header}
        <ErrorState message={getErrorMessage(channelsQuery.error)} onRetry={() => void channelsQuery.refetch()} />
      </div>
    )
  }

  return (
    <div className="page-stack">
      {header}

      {channels.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Bell size={26} aria-hidden="true" />}
            title="还没有通知渠道"
            description="添加一个渠道，之后就不用一直盯着运行记录。失败或需要你处理时，它会来通知你。"
            action={
              <Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={openCreate}>
                添加第一个渠道
              </Button>
            }
          />
        </div>
      ) : (
        <div className="channel-grid">
          {channels.map((channel) => (
            <article className="card channel-card" key={channel.id}>
              <div className="channel-head">
                <span className={cn('channel-icon', `channel-icon-${channel.type}`)}>
                  <ChannelGlyph type={channel.type} />
                </span>
                <div className="channel-copy">
                  <div className="channel-title-row">
                    <h2>{channel.name}</h2>
                    <Pill tone={channel.enabled ? 'success' : 'muted'}>{channel.enabled ? '已启用' : '已停用'}</Pill>
                  </div>
                  <p>
                    {CHANNEL_LABEL[channel.type] ?? channel.type} · 已配置 {channel.configuredFields.length} 个字段
                  </p>
                </div>
                <Switch
                  label={`${channel.enabled ? '停用' : '启用'}渠道 ${channel.name}`}
                  checked={channel.enabled}
                  onChange={() => void handleToggle(channel)}
                  disabled={togglingId === channel.id}
                />
              </div>

              <div className="channel-events">
                <span className="channel-label">通知事件</span>
                <div className="channel-event-pills">
                  {channel.events.length === 0 ? (
                    <span className="muted-text">未订阅任何事件，只能手动发送测试</span>
                  ) : (
                    channel.events.map((event) => (
                      <Pill key={event} tone={eventTone(event)}>
                        {NOTIFICATION_EVENT_OPTIONS.find((option) => option.value === event)?.label ?? event}
                      </Pill>
                    ))
                  )}
                </div>
              </div>

              <div className="channel-foot">
                <span className="channel-security">
                  <span className="channel-security-dot" aria-hidden="true" />
                  配置已加密保存，不在页面回显
                </span>
                <div className="channel-actions">
                  <Button
                    size="sm"
                    variant="soft"
                    icon={<Send size={14} aria-hidden="true" />}
                    loading={testingId === channel.id}
                    onClick={() => void handleTest(channel)}
                  >
                    发送测试
                  </Button>
                  <IconButton label={`编辑通知渠道 ${channel.name}`} onClick={() => openEdit(channel)}>
                    <Pencil size={16} aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    label={`删除通知渠道 ${channel.name}`}
                    variant="danger"
                    onClick={() => setDeleteTarget(channel)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </IconButton>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <p className="page-note">
        通知由服务端在每轮运行结束后异步发送，最多等待约 8 秒（SMTP 为 15 秒）且不会改变运行结果。目前支持 {NOTIFICATION_TYPE_OPTIONS.map((option) => option.label).join('、')}。
      </p>

      <NotificationDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        channel={editing}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
        title={deleteTarget ? `删除通知渠道「${deleteTarget.name}」？` : '删除通知渠道？'}
        description="删除后，这个渠道不会再收到任何运行事件；已发送的消息不会受影响。"
        confirmLabel="删除渠道"
        busy={deleteBusy}
      />
    </div>
  )
}
