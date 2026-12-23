import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, ExternalLink, Link2, Monitor, Pencil, Play, Plus, Search, Users } from 'lucide-react'
import type { AccountDto, SettingsDto } from '@rewards-console/contracts'
import { AccountDialog } from '../components/AccountDialog'
import { useRunDialog } from '../components/RunDialog'
import { Avatar, SessionBadge } from '../components/status'
import { useToast } from '../components/Toast'
import {
  Button,
  Callout,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  LoadingBlock,
  PageHeader,
  Pill,
} from '../components/ui'
import { api, getErrorMessage } from '../lib/api'
import { formatNumber, formatRelative } from '../lib/format'
import {
  discardReservedRemoteDesktopWindow,
  reserveRemoteDesktopWindow,
  revealRemoteDesktopWindow,
} from '../lib/remote-desktop'

export function AccountsPage() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const { openRun } = useRunDialog()
  const [query, setQuery] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<AccountDto | null>(null)
  const [connectingId, setConnectingId] = useState<string | null>(null)

  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountDto[]>('/api/accounts'),
    refetchInterval: 5_000,
  })
  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<SettingsDto>('/api/settings'),
  })

  const accounts = accountsQuery.data ?? []
  const liveDesktopUrl = settingsQuery.data?.liveDesktopUrl ?? null
  const filteredAccounts = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return accounts
    return accounts.filter(
      (account) => account.name.toLowerCase().includes(keyword) || account.email.toLowerCase().includes(keyword),
    )
  }, [accounts, query])

  function openCreate() {
    setEditing(null)
    setDialogOpen(true)
  }

  function openEdit(account: AccountDto) {
    setEditing(account)
    setDialogOpen(true)
  }

  async function handleConnect(account: AccountDto) {
    if (connectingId) return
    // 必须在点击事件里同步预留标签页，否则连接接口返回后再开窗会被浏览器拦截。
    const desktopWindow = reserveRemoteDesktopWindow(liveDesktopUrl)
    setConnectingId(account.id)
    try {
      const response = await api.post<{ account: AccountDto; message?: string }>(`/api/accounts/${account.id}/connect`)
      if (liveDesktopUrl) {
        const opened = revealRemoteDesktopWindow(desktopWindow)
        toast.push(
          opened
            ? response.message ?? '登录窗口已打开，已自动打开远程登录桌面。'
            : '登录窗口已打开，但浏览器拦截了远程桌面弹窗。请点击页面上的「打开远程登录桌面」。',
          opened ? 'success' : 'info',
        )
      } else {
        toast.push(response.message ?? '连接请求已发送', 'success')
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['overview'] }),
        queryClient.invalidateQueries({ queryKey: ['tasks'] }),
      ])
    } catch (caught) {
      discardReservedRemoteDesktopWindow(desktopWindow)
      toast.push(getErrorMessage(caught), 'error')
    } finally {
      setConnectingId(null)
    }
  }

  const header = (
    <PageHeader
      eyebrow="账号"
      title="你的 Rewards 账号"
      description="每个账号有独立的会话与任务配置。连接状态会实时显示，账号资料和凭证只保存在当前服务的数据目录。"
      actions={
        <Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={openCreate}>
          添加账号
        </Button>
      }
    />
  )

  if (accountsQuery.isLoading) {
    return (
      <div className="page-stack">
        {header}
        <div className="card">
          <LoadingBlock lines={5} />
        </div>
      </div>
    )
  }

  if (accountsQuery.isError) {
    return (
      <div className="page-stack">
        {header}
        <ErrorState message={getErrorMessage(accountsQuery.error)} onRetry={() => void accountsQuery.refetch()} />
      </div>
    )
  }

  if (accounts.length === 0) {
    return (
      <div className="page-stack">
        {header}
        <div className="card">
          <EmptyState
            icon={<Users size={26} aria-hidden="true" />}
            title="还没有账号"
            description="添加一个 Microsoft Rewards 账号后，可以为它连接会话、启用任务并安排计划。"
            action={
              <Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={openCreate}>
                添加第一个账号
              </Button>
            }
          />
        </div>
        <AccountDialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          account={editing}
          defaultTimezone={settingsQuery.data?.timezone ?? 'Asia/Shanghai'}
        />
      </div>
    )
  }

  return (
    <div className="page-stack">
      {header}
      {liveDesktopUrl ? (
        <Callout tone="info" icon={<Monitor size={18} aria-hidden="true" />}>
          <strong>登录在远程桌面中完成</strong>
          <p>
            {`点击账号旁的「连接」后，Chromium 会在服务器上的虚拟桌面中打开，并自动打开远程登录桌面（noVNC）；保存了密码的账号会自动尝试登录。如出现验证码、二次验证或自动填写未成功，请在远程桌面里的 Chromium 窗口中手动完成。登录成功后账号会自动变为「已连接」；如果浏览器拦截了弹窗，可点下方链接打开。`}
          </p>
          <p>
            <a className="text-link" href={liveDesktopUrl} target="_blank" rel="noreferrer">
              打开远程登录桌面 <ExternalLink size={13} aria-hidden="true" />
            </a>
          </p>
        </Callout>
      ) : null}
      <div className="card account-list-card">
        <div className="list-toolbar">
          <label className="search-field">
            <Search size={16} aria-hidden="true" />
            <span className="sr-only">搜索账号</span>
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索名称或邮箱…"
              type="search"
            />
          </label>
          <span className="muted-text">
            共 {accounts.length} 个账号{query.trim() ? `，匹配 ${filteredAccounts.length} 个` : ''}
          </span>
        </div>

        <div className="account-table" role="list" aria-label="账号列表">
          <div className="account-table-head" aria-hidden="true">
            <span>账号</span>
            <span>状态</span>
            <span>积分</span>
            <span>上次运行</span>
            <span>操作</span>
          </div>
          {filteredAccounts.length === 0 ? (
            <div className="table-empty">
              <p>没有匹配「{query.trim()}」的账号。</p>
              <button type="button" className="text-link" onClick={() => setQuery('')}>
                清空搜索
              </button>
            </div>
          ) : (
            filteredAccounts.map((account) => {
              const connected = account.sessionState === 'connected'
              return (
                <div className="account-row" role="listitem" key={account.id}>
                  <div className="account-cell-identity">
                    <Avatar name={account.name} size="md" />
                    <div className="account-identity-copy">
                      <Link to={`/accounts/${account.id}`} className="account-name-link">
                        {account.name}
                      </Link>
                      <span className="account-email">{account.email}</span>
                    </div>
                  </div>
                  <div className="account-cell-status" data-label="状态">
                    {account.enabled ? <SessionBadge state={account.sessionState} /> : <Pill tone="muted">已停用</Pill>}
                    {account.enabled && account.sessionState === 'connected' ? (
                      <small>{account.enabledTaskCount} 个任务已启用</small>
                    ) : account.enabled ? (
                      <small>{account.sessionMessage || '请先连接账号'}</small>
                    ) : (
                      <small>不会参与运行</small>
                    )}
                  </div>
                  <div className="account-cell-points" data-label="积分">
                    <strong>{formatNumber(account.points)}</strong>
                    <small>可用</small>
                  </div>
                  <div className="account-cell-last" data-label="上次运行">
                    <span>{formatRelative(account.lastRunAt)}</span>
                  </div>
                  <div className="account-cell-actions">
                    {account.enabled && connected ? (
                      <Button
                        size="sm"
                        variant="soft"
                        icon={<Play size={14} aria-hidden="true" />}
                        onClick={() => openRun([account.id])}
                      >
                        运行
                      </Button>
                    ) : account.enabled ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Link2 size={14} aria-hidden="true" />}
                        loading={connectingId === account.id}
                        onClick={() => void handleConnect(account)}
                      >
                        连接
                      </Button>
                    ) : null}
                    <IconButton label={`编辑 ${account.name}`} onClick={() => openEdit(account)}>
                      <Pencil size={16} aria-hidden="true" />
                    </IconButton>
                    <Link
                      to={`/accounts/${account.id}`}
                      className="icon-btn icon-btn-ghost icon-btn-md"
                      aria-label={`查看 ${account.name} 详情`}
                      title="查看账号详情"
                    >
                      <ChevronRight size={17} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      <AccountDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        account={editing}
        defaultTimezone={settingsQuery.data?.timezone ?? 'Asia/Shanghai'}
      />
    </div>
  )
}
