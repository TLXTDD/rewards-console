export function nowIso(): string {
  return new Date().toISOString()
}

export function toIso(date: Date): string {
  return date.toISOString()
}

export function isIsoInPast(iso: string | null | undefined): boolean {
  if (!iso) return true
  const time = Date.parse(iso)
  return Number.isFinite(time) && time <= Date.now()
}

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date())
    return true
  } catch {
    return false
  }
}

/** 按指定时区格式化日期键，形如 YYYY-MM-DD（en-CA 区域正好输出这种格式）。 */
export function dateKeyInTimezone(date: Date | string, timezone: string): string {
  const value = typeof date === 'string' ? new Date(date) : date
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(value)
  } catch {
    return value.toISOString().slice(0, 10)
  }
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime())
  copy.setUTCDate(copy.getUTCDate() + days)
  return copy
}

/** 生成从 `start` 到 `end`（含两端）的所有日期键，按 UTC 日历日逐个递增。 */
export function dateKeyRange(startDateKey: string, endDateKey: string): string[] {
  const [sy, sm, sd] = startDateKey.split('-').map(Number)
  const [ey, em, ed] = endDateKey.split('-').map(Number)
  const start = new Date(Date.UTC(sy, sm - 1, sd))
  const end = new Date(Date.UTC(ey, em - 1, ed))
  const keys: string[] = []
  for (let cursor = start; cursor.getTime() <= end.getTime(); cursor = addDays(cursor, 1)) {
    keys.push(cursor.toISOString().slice(0, 10))
  }
  return keys
}

/** 将 YYYY-MM-DD 日期键按日历天数前后平移。 */
export function shiftDateKey(dayKey: string, days: number): string {
  const [y, m, d] = dayKey.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}
