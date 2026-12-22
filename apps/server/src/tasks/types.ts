import type { AccountDto, AppMode, LogLevel, TaskConfig, TaskMeta } from '@rewards-console/contracts'
import { AbortRunError } from '../lib/errors'

export interface TaskDefinition extends TaskMeta {}

export type TaskResult =
  | {
      status: 'success' | 'partial'
      message: string
      pointsEarned?: number
/** 从站点读取到的绝对积分余额；优先于 pointsEarned 增量。 */
      pointsSnapshot?: { available: number; lifetime?: number }
      detail?: Record<string, unknown>
    }
  | {
      status: 'failed'
      code: string
      message: string
      detail?: Record<string, unknown>
    }
  | {
      status: 'needs_human'
      reason: 'login' | 'challenge' | 'unknown'
      message: string
    }

export interface TaskContext {
  runId: string
  account: AccountDto
  config: TaskConfig
  mode: AppMode
  phaseMs: number
  signal: AbortSignal
  log: (level: LogLevel, message: string, data?: Record<string, unknown>) => void
  sleep: (ms: number) => Promise<void>
}

export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new AbortRunError())
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, Math.max(0, ms))
    const onAbort = () => {
      clearTimeout(timer)
      reject(new AbortRunError())
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}
