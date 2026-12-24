import { CalendarCheck2, Gift, ListChecks, Search, ShieldCheck } from 'lucide-react'
import type { TaskMeta } from '@rewards-console/contracts'
import { useI18n } from '../i18n'
import { cn } from '../lib/cn'
import { Pill } from './ui'

export const taskIcons: Record<string, typeof ShieldCheck> = {
  'session.check': ShieldCheck,
  'rewards.daily': CalendarCheck2,
  'rewards.search': Search,
  'rewards.activities': Gift,
  'rewards.dailyTasks': ListChecks,
}

export const taskAccentClass: Record<string, string> = {
  sage: 'task-accent-sage',
  amber: 'task-accent-amber',
  blue: 'task-accent-blue',
  coral: 'task-accent-coral',
}

export function TaskGlyph({ taskId, size = 20 }: { taskId: string; size?: number }) {
  const Icon = taskIcons[taskId] ?? ShieldCheck
  return <Icon size={size} aria-hidden="true" />
}

export function LiveSupportBadge({ support }: { support: TaskMeta['liveSupport'] }) {
  const { t } = useI18n()
  if (support === 'full') {
    return (
      <Pill tone="success" className="live-support-pill">
        {t('已适配')}
      </Pill>
    )
  }
  if (support === 'partial') {
    return (
      <Pill tone="warning" className="live-support-pill">
        {t('部分支持')}
      </Pill>
    )
  }
  return (
    <Pill tone="muted" className="live-support-pill">
      {t('未适配')}
    </Pill>
  )
}

export function TaskVisual({
  taskId,
  accent,
  size = 'md',
}: {
  taskId: string
  accent: string
  size?: 'sm' | 'md' | 'lg'
}) {
  return (
    <span className={cn('task-visual', `task-visual-${size}`, taskAccentClass[accent] ?? 'task-accent-sage')}>
      <TaskGlyph taskId={taskId} size={size === 'lg' ? 26 : size === 'sm' ? 16 : 20} />
    </span>
  )
}
