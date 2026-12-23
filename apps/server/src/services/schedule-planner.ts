import { createHash } from 'node:crypto'

export const DEFAULT_RANDOM_WINDOW_MINUTES = 30
export const MAX_RANDOM_WINDOW_MINUTES = 180

export interface PlannedAccountRun {
  accountId: string
  offsetSeconds: number
  runAt: string
}

/** 把界面上的分钟（允许小数，方便测试与 API 精确控制）转换为内部使用的整秒。 */
export function randomWindowSecondsFromMinutes(minutes: number | undefined): number {
  const value = minutes ?? DEFAULT_RANDOM_WINDOW_MINUTES
  if (!Number.isFinite(value)) return DEFAULT_RANDOM_WINDOW_MINUTES * 60
  return Math.max(0, Math.min(MAX_RANDOM_WINDOW_MINUTES * 60, Math.round(value * 60)))
}

export function randomWindowMinutesFromSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_RANDOM_WINDOW_MINUTES
  return Math.round(Math.max(0, Math.min(MAX_RANDOM_WINDOW_MINUTES * 60, seconds)) / 60 * 100) / 100
}

/**
 * 为一次计划触发计算每个账号的随机执行时间。
 *
 * - 以 `seed + 基准触发时间 + 账号` 做 SHA-256，因此同一账号在任意时刻预览到的
 *   下一次时间与实际调度完全一致；不同日期/触发批次会得到不同偏移。
 * - 先按哈希打乱账号顺序，再把 `[0, windowSeconds]` 均分成互不重叠的时间槽，
 *   每个账号在自己的时间槽内随机取秒。这样账号越多也尽量分散，且窗口内时间不重复。
 * - windowSeconds=0 时全部在基准时间立即执行。
 */
export function planAccountRuns(
  seed: string,
  base: Date,
  accountIds: string[],
  windowSeconds: number,
): PlannedAccountRun[] {
  const baseMs = Math.floor(base.getTime() / 1000) * 1000
  if (!Number.isFinite(baseMs)) return []
  const ids = [...new Set(accountIds)].filter(Boolean)
  if (ids.length === 0) return []
  const totalSeconds = Math.max(0, Math.min(MAX_RANDOM_WINDOW_MINUTES * 60, Math.round(windowSeconds)))
  const items = ids
    .map((accountId) => ({
      accountId,
      hash: createHash('sha256').update(`${seed}:${baseMs}:${accountId}`).digest('hex'),
    }))
    .sort((left, right) => left.hash.localeCompare(right.hash) || left.accountId.localeCompare(right.accountId))

  const span = totalSeconds + 1
  const plans = items.map((item, index) => {
    let offsetSeconds = 0
    if (totalSeconds > 0) {
      if (span >= items.length) {
        const slotStart = Math.floor((index * span) / items.length)
        const slotEnd = Math.floor(((index + 1) * span) / items.length) - 1
        const width = Math.max(1, slotEnd - slotStart + 1)
        const random = Number.parseInt(item.hash.slice(8, 16), 16) >>> 0
        offsetSeconds = slotStart + (random % width)
      } else {
        offsetSeconds = Math.min(
          totalSeconds,
          Math.floor((index * totalSeconds) / Math.max(1, items.length - 1)),
        )
      }
    }
    return {
      accountId: item.accountId,
      offsetSeconds,
      runAt: new Date(baseMs + offsetSeconds * 1000).toISOString(),
    }
  })
  return plans.sort(
    (left, right) => left.offsetSeconds - right.offsetSeconds || left.accountId.localeCompare(right.accountId),
  )
}
