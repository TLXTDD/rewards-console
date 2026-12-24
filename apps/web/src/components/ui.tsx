import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  LoaderCircle,
  RefreshCw,
  X,
} from 'lucide-react'
import { useI18n } from '../i18n'
import { cn } from '../lib/cn'

/* -------------------------------------------------------------------------- */
/* 按钮                                                                        */
/* -------------------------------------------------------------------------- */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'soft' | 'danger' | 'lime'
export type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: ReactNode
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn('btn', `btn-${variant}`, `btn-${size}`, loading && 'is-loading', className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : icon}
      {children !== undefined && children !== null ? <span className="btn-label">{children}</span> : null}
    </button>
  )
}

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label: string
  children: ReactNode
  variant?: 'ghost' | 'soft' | 'danger'
  size?: 'sm' | 'md'
}

export function IconButton({
  label,
  children,
  variant = 'ghost',
  size = 'md',
  className,
  disabled,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn('icon-btn', `icon-btn-${variant}`, `icon-btn-${size}`, className)}
      disabled={disabled}
      {...rest}
    >
      {children}
    </button>
  )
}

/* -------------------------------------------------------------------------- */
/* 基础容器与表面                                                              */
/* -------------------------------------------------------------------------- */

export type PillTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'muted' | 'lime' | 'dark'

export function Pill({
  tone = 'neutral',
  children,
  icon,
  className,
}: {
  tone?: PillTone
  children: ReactNode
  icon?: ReactNode
  className?: string
}) {
  return (
    <span className={cn('pill', `pill-${tone}`, className)}>
      {icon}
      {children}
    </span>
  )
}

export function Callout({
  tone = 'info',
  children,
  className,
  icon,
}: {
  tone?: 'info' | 'warning' | 'success' | 'danger' | 'neutral'
  children: ReactNode
  className?: string
  icon?: ReactNode
}) {
  const fallbackIcon =
    tone === 'warning' ? (
      <AlertTriangle size={18} aria-hidden="true" />
    ) : tone === 'success' ? (
      <CheckCircle2 size={18} aria-hidden="true" />
    ) : tone === 'danger' ? (
      <AlertCircle size={18} aria-hidden="true" />
    ) : tone === 'neutral' ? (
      <Info size={18} aria-hidden="true" />
    ) : (
      <Info size={18} aria-hidden="true" />
    )
  return (
    <div className={cn('callout', `callout-${tone}`, className)} role={tone === 'danger' ? 'alert' : undefined}>
      <span className="callout-icon">{icon ?? fallbackIcon}</span>
      <div className="callout-content">{children}</div>
    </div>
  )
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: ReactNode
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="page-head">
      <div className="page-head-copy">
        {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
        <h1>{title}</h1>
        {description ? <p className="page-lede">{description}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode
  title: string
  description?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('empty-state', className)}>
      {icon ? <div className="empty-icon">{icon}</div> : null}
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  )
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <LoaderCircle size={size} className="spin" aria-hidden="true" />
}

export function LoadingBlock({ lines = 3, className }: { lines?: number; className?: string }) {
  const { t } = useI18n()
  return (
    <div className={cn('loading-block', className)} aria-busy="true" aria-label={t('正在加载')}>
      {Array.from({ length: lines }).map((_, index) => (
        <div
          key={index}
          className="skeleton skeleton-line"
          style={{ width: `${index === lines - 1 ? 55 : 92 - (index % 3) * 8}%` }}
        />
      ))}
    </div>
  )
}

export function ErrorState({
  message,
  onRetry,
  compact = false,
}: {
  message: string
  onRetry?: () => void
  compact?: boolean
}) {
  const { t } = useI18n()
  return (
    <div className={cn('error-state', compact && 'error-state-compact')} role="alert">
      <AlertCircle size={20} aria-hidden="true" />
      <div>
        <strong>{t('加载失败')}</strong>
        <p>{message}</p>
      </div>
      {onRetry ? (
        <Button size="sm" variant="secondary" icon={<RefreshCw size={14} />} onClick={onRetry}>
          {t('重试')}
        </Button>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* 表单控件                                                                    */
/* -------------------------------------------------------------------------- */

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
  className,
}: {
  label?: ReactNode
  htmlFor?: string
  hint?: ReactNode
  error?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('field', className)}>
      {label ? (
        <label className="field-label" htmlFor={htmlFor}>
          {label}
        </label>
      ) : null}
      {children}
      {hint ? <p className="field-hint">{hint}</p> : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn('input', className)} {...rest} />
}

export function Select({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn('input', 'select', className)} {...rest} />
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn('input', 'textarea', className)} {...rest} />
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      className={cn('switch', checked && 'is-on')}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation()
        onChange(!checked)
      }}
    >
      <span className="switch-thumb" />
    </button>
  )
}

/* -------------------------------------------------------------------------- */
/* 模态框                                                                      */
/* -------------------------------------------------------------------------- */

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  dismissible = true,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  dismissible?: boolean
}) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) dialog.showModal()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [open])

  return (
    <dialog
      ref={dialogRef}
      className={cn('modal', `modal-${size}`)}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        if (dismissible) onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && dismissible) onClose()
      }}
    >
      <div className="modal-card">
        <header className="modal-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description ? <p>{description}</p> : null}
          </div>
          <IconButton label={t('关闭')} onClick={() => onClose()} disabled={!dismissible}>
            <X size={18} aria-hidden="true" />
          </IconButton>
        </header>
        {children ? <div className="modal-body">{children}</div> : null}
        {footer ? <footer className="modal-foot">{footer}</footer> : null}
      </div>
    </dialog>
  )
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  tone = 'danger',
  busy = false,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  description: ReactNode
  confirmLabel?: string
  tone?: 'danger' | 'primary'
  busy?: boolean
}) {
  const { t } = useI18n()
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      dismissible={!busy}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('取消')}
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={busy}>
            {confirmLabel ?? t('确认')}
          </Button>
        </>
      }
    />
  )
}

/* -------------------------------------------------------------------------- */
/* 其他                                                                        */
/* -------------------------------------------------------------------------- */

export function InlineNote({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('inline-note', className)}>{children}</p>
}

export function Divider({ className }: { className?: string }) {
  return <hr className={cn('divider', className)} />
}
