import type { ReactNode } from 'react'
import {
  runStatusLabels,
  sessionStateLabels,
  type RunStatus,
  type SessionState,
  type StepStatus,
} from '@rewards-console/contracts'
import { useI18n } from '../i18n'
import { cn } from '../lib/cn'
import {
  avatarTone,
  initials,
  runTone,
  sessionTone,
  stepStatusLabels,
  stepTone,
  triggerLabels,
  triggerTone,
} from '../lib/format'
import { Pill, type PillTone } from './ui'

export function Avatar({
  name,
  size = 'md',
  className,
}: {
  name: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  className?: string
}) {
  return (
    <span
      className={cn('avatar', `avatar-${size}`, `avatar-tone-${avatarTone(name)}`, className)}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  )
}

export function RunStatusBadge({ status }: { status: RunStatus }) {
  const { t } = useI18n()
  const tone = runTone[status] as PillTone
  return (
    <Pill tone={tone} className="status-pill">
      <span className={cn('status-dot', status === 'running' && 'is-pulsing')} aria-hidden="true" />
      {t(runStatusLabels[status])}
    </Pill>
  )
}

export function SessionBadge({ state }: { state: SessionState }) {
  const { t } = useI18n()
  const tone = sessionTone[state] as PillTone
  return (
    <Pill tone={tone} className="status-pill">
      <span className={cn('status-dot', state === 'connected' && 'is-on')} aria-hidden="true" />
      {t(sessionStateLabels[state])}
    </Pill>
  )
}

export function StepStatusBadge({ status }: { status: StepStatus }) {
  const { t } = useI18n()
  const tone = stepTone[status] as PillTone
  return (
    <Pill tone={tone} className="status-pill step-pill">
      <span className={cn('status-dot', status === 'running' && 'is-pulsing')} aria-hidden="true" />
      {t(stepStatusLabels[status])}
    </Pill>
  )
}

export function TriggerBadge({ trigger }: { trigger: string }) {
  const { t } = useI18n()
  const label = triggerLabels[trigger]
  return (
    <Pill tone={(triggerTone[trigger] ?? 'neutral') as PillTone} className="trigger-pill">
      {label ? t(label) : trigger}
    </Pill>
  )
}

export function TextBadge({ children }: { children: ReactNode }) {
  return <span className="text-badge">{children}</span>
}
