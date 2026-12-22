import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import type { RunDto } from '@rewards-console/contracts'
import { formatDateTime, formatRelative, triggerLabels } from '../lib/format'
import { RunStatusBadge } from './status'

export function RunList({ runs, hideAccount = false }: { runs: RunDto[]; hideAccount?: boolean }) {
  return (
    <div className="run-list">
      {runs.map((run) => (
        <Link to={`/runs/${run.id}`} className="run-row" key={run.id}>
          <div className="run-row-state">
            <RunStatusBadge status={run.status} />
          </div>
          <div className="run-row-main">
            <div className="run-row-title">
              {hideAccount ? null : <strong>{run.accountName}</strong>}
              {hideAccount ? null : <span className="dot-sep" aria-hidden="true">·</span>}
              <span className="run-row-tasks">
                {run.taskNames.length > 0 ? run.taskNames.slice(0, 3).join('、') : '没有任务'}
                {run.taskNames.length > 3 ? ` 等 ${run.taskNames.length} 项` : ''}
              </span>
            </div>
            <p className="run-row-summary">{run.summary ?? (run.status === 'queued' ? '等待开始' : '尚无摘要')}</p>
          </div>
          <div className="run-row-meta">
            <span>{triggerLabels[run.trigger] ?? run.trigger}</span>
            <time dateTime={run.createdAt} title={formatDateTime(run.createdAt)}>
              {formatRelative(run.createdAt)}
            </time>
          </div>
          <ChevronRight size={16} className="run-row-chevron" aria-hidden="true" />
        </Link>
      ))}
    </div>
  )
}
