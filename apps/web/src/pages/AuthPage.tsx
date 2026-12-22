import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight, History, LockKeyhole, ShieldCheck, Sparkles } from 'lucide-react'
import type { AuthStatusDto } from '@rewards-console/contracts'
import { api, getErrorMessage } from '../lib/api'
import { Button, Callout, Field, Input } from '../components/ui'
import { useToast } from '../components/Toast'

export function AuthPage({ mode }: { mode: 'login' | 'setup' }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError(null)
    if (mode === 'setup') {
      if (password.length < 8) {
        setError('密码至少需要 8 位。')
        return
      }
      if (password !== confirm) {
        setError('两次输入的密码不一致。')
        return
      }
    }
    setBusy(true)
    try {
      if (mode === 'setup') {
        await api.post<{ username: string }>('/api/auth/setup', { username: username.trim(), password })
        toast.push('管理员已创建，欢迎使用 Rewards Console。', 'success')
      } else {
        await api.post<{ username: string }>('/api/auth/login', { username: username.trim(), password })
      }
      const authStatus = await api.get<AuthStatusDto>('/api/auth/status')
      queryClient.setQueryData(['auth-status'], authStatus)
    } catch (caught) {
      setError(getErrorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <aside className="auth-story">
        <div className="auth-story-top">
          <span className="brand-mark">
            <Sparkles size={20} aria-hidden="true" />
          </span>
          <span className="auth-brand-copy">
            <strong>Rewards Console</strong>
            <small>奖励控制台</small>
          </span>
        </div>

        <div className="auth-story-copy">
          <span className="eyebrow eyebrow-light">自托管 · 全栈自研</span>
          <h1>
            把每天的重复任务，
            <br />
            收进一个安静的控制台。
          </h1>
          <p>
            账号、计划、运行记录和积分走势都在同一个地方。需要你出面的时候，它会停下来提醒你。
          </p>
        </div>

        <div className="auth-preview" aria-hidden="true">
          <div className="auth-preview-head">
            <span>今日巡航</span>
            <span className="auth-preview-tag">界面示意</span>
          </div>
          <div className="auth-preview-row">
            <span className="preview-avatar preview-avatar-a">陈</span>
            <span className="preview-copy">
              <strong>陈一</strong>
              <small>每日活动 · 必应搜索打卡</small>
            </span>
            <span className="preview-ok">已完成</span>
          </div>
          <div className="auth-preview-row">
            <span className="preview-avatar preview-avatar-b">林</span>
            <span className="preview-copy">
              <strong>林溪</strong>
              <small>会话体检 · 必应搜索打卡</small>
            </span>
            <span className="preview-ok">已完成</span>
          </div>
          <div className="auth-preview-row">
            <span className="preview-avatar preview-avatar-c">满</span>
            <span className="preview-copy">
              <strong>小满</strong>
              <small>等待你重新连接账号</small>
            </span>
            <span className="preview-attention">待处理</span>
          </div>
          <div className="auth-preview-footer">
            <span>下次计划</span>
            <strong>明天 08:00</strong>
            <i />
          </div>
        </div>

        <div className="auth-features">
          <span>
            <ShieldCheck size={15} aria-hidden="true" /> 数据留在本机
          </span>
          <span>
            <History size={15} aria-hidden="true" /> 每轮运行都有记录
          </span>
          <span>
            <LockKeyhole size={15} aria-hidden="true" /> 凭证加密保存
          </span>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <div className="auth-mobile-brand">
            <span className="brand-mark brand-mark-sm">
              <Sparkles size={16} aria-hidden="true" />
            </span>
            <strong>Rewards Console</strong>
          </div>
          <span className="eyebrow">{mode === 'setup' ? '首次启动' : '管理员登录'}</span>
          <h2>{mode === 'setup' ? '先创建你的管理员' : '欢迎回来'}</h2>
          <p className="auth-instructions">
            {mode === 'setup'
              ? '这是一个只属于你的自托管控制台。设置好管理员后，添加 Rewards 账号并连接浏览器即可开始。'
              : '输入管理员账号和密码，继续查看今天的任务情况。'}
          </p>

          {error ? (
            <Callout tone="danger">
              <strong>{mode === 'setup' ? '初始化没有完成' : '登录没有成功'}</strong>
              <p>{error}</p>
            </Callout>
          ) : null}

          <form className="auth-form" onSubmit={handleSubmit}>
            <Field label="用户名" htmlFor="auth-username">
              <Input
                id="auth-username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                autoFocus
                maxLength={40}
                placeholder="例如：admin"
                required
              />
            </Field>
            <Field label="密码" htmlFor="auth-password" hint={mode === 'setup' ? '至少 8 位。请使用只有自己知道的密码。' : undefined}>
              <Input
                id="auth-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                maxLength={200}
                placeholder={mode === 'setup' ? '至少 8 位' : '输入密码'}
                minLength={mode === 'setup' ? 8 : undefined}
                required
              />
            </Field>
            {mode === 'setup' ? (
              <Field label="确认密码" htmlFor="auth-confirm">
                <Input
                  id="auth-confirm"
                  type="password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  autoComplete="new-password"
                  placeholder="再输入一次密码"
                  required
                />
              </Field>
            ) : null}
            <Button type="submit" variant="primary" size="lg" loading={busy} className="auth-submit">
              {mode === 'setup' ? '创建管理员并进入' : '登录'}
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </form>

          <p className="auth-footnote">
            {mode === 'setup'
              ? '管理员信息只保存在这台机器的本地数据库里。之后可以在设置中修改密码。'
              : '登录会话保存在 HttpOnly Cookie 中。数据、账号和积分都只在自己的部署里。'}
          </p>
        </div>
      </main>
    </div>
  )
}
