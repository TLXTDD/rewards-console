import type { RunStatus } from '@rewards-console/contracts'
import { serverT } from '../i18n'

/**
 * 服务端生成文案时使用的运行状态标签。
 * contracts 里的 runStatusLabels 只保留中文基准；这里按当前服务端语言生成，
 * 保证历史记录落库时带的是生成当刻的语言。
 */
export function runStatusLabel(status: RunStatus | string): string {
  switch (status) {
    case 'queued':
      return serverT('排队中', 'Queued')
    case 'running':
      return serverT('运行中', 'Running')
    case 'succeeded':
      return serverT('已完成', 'Succeeded')
    case 'partial':
      return serverT('部分完成', 'Partially completed')
    case 'failed':
      return serverT('失败', 'Failed')
    case 'needs_human':
      return serverT('需人工处理', 'Needs attention')
    case 'cancelled':
      return serverT('已取消', 'Cancelled')
    case 'interrupted':
      return serverT('被中断', 'Interrupted')
    default:
      return String(status)
  }
}
