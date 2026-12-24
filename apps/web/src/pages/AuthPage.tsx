import { useEffect, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight, History, Languages, LockKeyhole, ShieldCheck, Sparkles } from 'lucide-react'
import type { AppLanguage, AuthStatusDto } from '@rewards-console/contracts'
import { useI18n } from '../i18n'
import { ApiError, api, getErrorMessage } from '../lib/api'
import { Button, Callout, Field, Input } from '../components/ui'
import { useToast } from '../components/Toast'

export function AuthPage({ mode }: { mode: 'login' | 'setup' }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const { t, language, setLanguage } = useI18n()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    document.title = `${t(mode === 'setup' ? '首次启动' : '管理员登录')} · Rewards Console`
  }, [language, mode])

  function toggleLanguage() {
    const next: AppLanguage = language === 'zh-CN' ? 'en-US' : 'zh-CN'
    setLanguage(next)
  }

  // 登录前的请求尚未按服务端设置同步界面语言，错误码在客户端按当前登录页语言映射。
  function authErrorMessage(caught: unknown): string {
    if (caught instanceof ApiError) {
      if (caught.code === 'INVALID_CREDENTIALS') return t('用户名或密码不正确')
      if (caught.code === 'LOGIN_THROTTLED') return t('尝试次数过多，请稍后再试')
      if (caught.code === 'SETUP_COMPLETE') return t('管理员已经初始化过，请直接登录')
      if (caught.code === 'SETUP_REQUIRED') return t('请先初始化管理员账号')
    }
    return getErrorMessage(caught)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError(null)
    if (!username.trim()) {
      setError(t('请输入用户名'))
      return
    }
    if (mode === 'setup') {
      if (password.length < 8) {
        setError(t('密码至少需要 8 位。'))
        return
      }
      if (password !== confirm) {
        setError(t('两次输入的密码不一致。'))
        return
      }
    }
    setBusy(true)
    try {
      if (mode === 'setup') {
        await api.post<{ username: string }>('/api/auth/setup', { username: username.trim(), password })
        toast.push(t('管理员已创建，欢迎使用 Rewards Console。'), 'success')
      } else {
        await api.post<{ username: string }>('/api/auth/login', { username: username.trim(), password })
      }
      // 登录页选择的界面语言同步为服务端语言，登录后的控制台/任务/通知保持一致。
      await api.patch('/api/settings', { language }).catch(() => undefined)
      const authStatus = await api.get<AuthStatusDto>('/api/auth/status')
      queryClient.setQueryData(['auth-status'], authStatus)
    } catch (caught) {
      setError(authErrorMessage(caught))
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
            <small>{t('奖励控制台')}</small>
          </span>
        </div>

        <div className="auth-story-copy">
          <span className="eyebrow eyebrow-light">{t('自托管 · 全栈自研')}</span>
          <h1>
            {t('把每天的重复任务，')}
            <br />
            {t('收进一个安静的控制台。')}
          </h1>
          <p>
            {t('账号、计划、运行记录和积分走势都在同一个地方。需要你出面的时候，它会停下来提醒你。')}
          </p>
        </div>

        <div className="auth-preview" aria-hidden="true">
          <div className="auth-preview-head">
            <span>{t('今日巡航')}</span>
            <span className="auth-preview-tag">{t('界面示意')}</span>
          </div>
          <div className="auth-preview-row">
            <span className="preview-avatar preview-avatar-a">{t('陈')}</span>
            <span className="preview-copy">
              <strong>{t('陈一')}</strong>
              <small>{t('每日活动 · 必应搜索打卡')}</small>
            </span>
            <span className="preview-ok">{t('已完成')}</span>
          </div>
          <div className="auth-preview-row">
            <span className="preview-avatar preview-avatar-b">{t('林')}</span>
            <span className="preview-copy">
              <strong>{t('林溪')}</strong>
              <small>{t('会话体检 · 必应搜索打卡')}</small>
            </span>
            <span className="preview-ok">{t('已完成')}</span>
          </div>
          <div className="auth-preview-row">
            <span className="preview-avatar preview-avatar-c">{t('满')}</span>
            <span className="preview-copy">
              <strong>{t('小满')}</strong>
              <small>{t('等待你重新连接账号')}</small>
            </span>
            <span className="preview-attention">{t('待处理')}</span>
          </div>
          <div className="auth-preview-footer">
            <span>{t('下次计划')}</span>
            <strong>{t('明天 08:00')}</strong>
            <i />
          </div>
        </div>

        <div className="auth-features">
          <span>
            <ShieldCheck size={15} aria-hidden="true" /> {t('数据留在本机')}
          </span>
          <span>
            <History size={15} aria-hidden="true" /> {t('每轮运行都有记录')}
          </span>
          <span>
            <LockKeyhole size={15} aria-hidden="true" /> {t('凭证加密保存')}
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
          <div className="auth-topline">
            <span className="eyebrow">{mode === 'setup' ? t('首次启动') : t('管理员登录')}</span>
            <button type="button" className="auth-lang-switch" onClick={toggleLanguage} aria-label={t('切换界面语言')}>
              <Languages size={14} aria-hidden="true" />
              {language === 'zh-CN' ? 'English' : '中文'}
            </button>
          </div>
          <h2>{mode === 'setup' ? t('先创建你的管理员') : t('欢迎回来')}</h2>
          <p className="auth-instructions">
            {mode === 'setup'
              ? t('这是一个只属于你的自托管控制台。设置好管理员后，添加 Rewards 账号并连接浏览器即可开始。')
              : t('输入管理员账号和密码，继续查看今天的任务情况。')}
          </p>

          {error ? (
            <Callout tone="danger">
              <strong>{mode === 'setup' ? t('初始化没有完成') : t('登录没有成功')}</strong>
              <p>{error}</p>
            </Callout>
          ) : null}

          <form className="auth-form" onSubmit={handleSubmit}>
            <Field label={t('用户名')} htmlFor="auth-username">
              <Input
                id="auth-username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                autoFocus
                maxLength={40}
                placeholder={t('例如：admin')}
                required
              />
            </Field>
            <Field
              label={t('密码')}
              htmlFor="auth-password"
              hint={mode === 'setup' ? t('至少 8 位。请使用只有自己知道的密码。') : undefined}
            >
              <Input
                id="auth-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                maxLength={200}
                placeholder={mode === 'setup' ? t('至少 8 位') : t('输入密码')}
                minLength={mode === 'setup' ? 8 : undefined}
                required
              />
            </Field>
            {mode === 'setup' ? (
              <Field label={t('确认密码')} htmlFor="auth-confirm">
                <Input
                  id="auth-confirm"
                  type="password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  autoComplete="new-password"
                  placeholder={t('再输入一次密码')}
                  required
                />
              </Field>
            ) : null}
            <Button type="submit" variant="primary" size="lg" loading={busy} className="auth-submit">
              {mode === 'setup' ? t('创建管理员并进入') : t('登录')}
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </form>

          <p className="auth-footnote">
            {mode === 'setup'
              ? t('管理员信息只保存在这台机器的本地数据库里。之后可以在设置中修改密码。')
              : t('登录会话保存在 HttpOnly Cookie 中。数据、账号和积分都只在自己的部署里。')}
          </p>
        </div>
      </main>
    </div>
  )
}
