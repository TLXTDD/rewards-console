import { useEffect, useId, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { AccountDto } from '@rewards-console/contracts'
import { api, getErrorMessage } from '../lib/api'
import { LOCALE_OPTIONS, TIMEZONE_OPTIONS } from '../lib/constants'
import { useI18n } from '../i18n'
import { Button, Callout, Field, Input, Modal, Select, Textarea } from './ui'
import { useToast } from './Toast'

interface AccountDialogProps {
  open: boolean
  onClose: () => void
  account?: AccountDto | null
  defaultTimezone?: string
  onSaved?: (account: AccountDto) => void
}

export function AccountDialog({ open, onClose, account, defaultTimezone = 'Asia/Shanghai', onSaved }: AccountDialogProps) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const formId = useId()
  const editing = Boolean(account)
  const { t } = useI18n()

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [locale, setLocale] = useState('zh-CN')
  const [timezone, setTimezone] = useState(defaultTimezone)
  const [enabled, setEnabled] = useState(true)
  const [password, setPassword] = useState('')
  const [totpSecret, setTotpSecret] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(account?.name ?? '')
    setEmail(account?.email ?? '')
    setLocale(account?.locale ?? 'zh-CN')
    setTimezone(account?.timezone ?? defaultTimezone)
    setEnabled(account?.enabled ?? true)
    setPassword('')
    setTotpSecret('')
    setNotes(account?.notes ?? '')
    setError(null)
    setBusy(false)
  }, [open, account?.id, defaultTimezone])

  const localeOptions = LOCALE_OPTIONS.some((option) => option.value === locale)
    ? LOCALE_OPTIONS
    : [{ value: locale, label: locale }, ...LOCALE_OPTIONS]
  const timezoneOptions = TIMEZONE_OPTIONS.includes(timezone) ? TIMEZONE_OPTIONS : [timezone, ...TIMEZONE_OPTIONS]

  function closeDialog() {
  // 密码与 TOTP 密钥不需要在对话框关闭后继续保留。
    setPassword('')
    setTotpSecret('')
    onClose()
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError(null)
    setBusy(true)
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        email: email.trim(),
        locale,
        timezone,
        enabled,
        notes: notes.trim(),
      }
      if (password !== '') payload.password = password
      if (totpSecret.trim() !== '') payload.totpSecret = totpSecret.trim()

      const saved = editing && account
        ? await api.patch<AccountDto>(`/api/accounts/${account.id}`, payload)
        : await api.post<AccountDto>('/api/accounts', payload)

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['overview'] }),
        queryClient.invalidateQueries({ queryKey: ['tasks'] }),
        queryClient.invalidateQueries({ queryKey: ['settings'] }),
        ...(editing && account ? [queryClient.invalidateQueries({ queryKey: ['account', account.id] })] : []),
      ])
      toast.push(editing ? t('账号信息已更新') : t('账号已创建。下一步请到账号页完成连接。'), 'success')
      setPassword('')
      setTotpSecret('')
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
      title={editing ? t('编辑账号') : t('添加账号')}
      description={
        editing
          ? t('修改账号资料。密码和 TOTP 密钥只会加密保存在本机，接口与页面都不会回显。')
          : t('账号密码与 TOTP 密钥都是可选项，保存时会用主密钥加密。你也可以先创建账号，稍后再补充。')
      }
      size="lg"
      dismissible={!busy}
      footer={
        <>
          <Button onClick={closeDialog} disabled={busy}>
            {t('取消')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            {editing ? t('保存修改') : t('创建账号')}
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
        <div className="form-grid cols-2">
          <Field label={t('账号名称')} htmlFor="account-name">
            <Input
              id="account-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('例如：主账号')}
              maxLength={50}
              autoFocus
              required
            />
          </Field>
          <Field label={t('Microsoft 邮箱')} htmlFor="account-email">
            <Input
              id="account-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@outlook.com"
              autoComplete="off"
              required
            />
          </Field>
        </div>
        <div className="form-grid cols-2">
          <Field label={t('界面语言')} htmlFor="account-locale" hint={t('用于浏览器 locale 设置。')}>
            <Select id="account-locale" value={locale} onChange={(event) => setLocale(event.target.value)}>
              {localeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.label)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('账号时区')} htmlFor="account-timezone" hint={t('决定每日任务完成状态的日期边界。')}>
            <Select id="account-timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)}>
              {timezoneOptions.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="form-grid cols-2">
          <Field
            label={t('登录密码（可选）')}
            htmlFor="account-password"
            hint={
              editing
                ? account?.hasPassword
                  ? t('已保存密码。留空表示不修改。连接时会尝试用它自动登录；验证码/二次验证仍需手动完成。')
                  : t('当前没有保存密码，填写后会加密保存，并在连接时尝试自动登录。')
                : t('填写后会加密保存在本机，不会在界面中回显；连接时会尝试用它自动登录，验证码/二次验证仍需手动完成。')
            }
          >
            <Input
              id="account-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={editing ? t('留空保持不变') : t('可留空')}
              autoComplete="new-password"
              maxLength={300}
            />
          </Field>
          <Field
            label={t('TOTP 密钥（可选）')}
            htmlFor="account-totp"
            hint={
              editing
                ? account?.hasTotp
                  ? t('已保存 TOTP 密钥。留空表示不修改。当前版本需手动完成验证。')
                  : t('当前没有保存 TOTP 密钥。')
                : t('仅加密保存，当前版本不自动填写二次验证码。')
            }
          >
            <Input
              id="account-totp"
              type="password"
              value={totpSecret}
              onChange={(event) => setTotpSecret(event.target.value)}
              placeholder={editing ? t('留空保持不变') : t('可留空')}
              autoComplete="new-password"
              maxLength={300}
            />
          </Field>
        </div>
        <Field label={t('备注')} htmlFor="account-notes" hint={t('例如账号用途、地区说明；最多 500 字。')}>
          <Textarea
            id="account-notes"
            rows={2}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder={t('写一些只有自己需要知道的备注')}
            maxLength={500}
          />
        </Field>
        <label className="check-row">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
            className="checkbox"
          />
          <span>
            <strong>{t('启用这个账号')}</strong>
            <small>{t('停用后不会参与计划调度或立即运行，但历史记录会保留。')}</small>
          </span>
        </label>
      </form>
    </Modal>
  )
}
