import type { PointsAccountDto, PointsDto, PointsSeriesPoint, PointsSnapshotDto } from '@rewards-console/contracts'
import type { Db } from '../db/database'
import { dateKeyInTimezone, dateKeyRange, shiftDateKey } from '../lib/time'

interface PointsAccountRow {
  id: string
  name: string
  points: number
  lifetime_points: number
  points_updated_at: string | null
}

interface SnapshotRow {
  id: number
  account_id: string
  captured_at: string
  available: number
  lifetime: number
  source: string
  account_name?: string
}

const ALLOWED_DAYS = new Set([7, 30, 90])

export function normalizeDays(days: number | undefined): number {
  return days !== undefined && ALLOWED_DAYS.has(days) ? days : 30
}

export function getPoints(db: Db, requestedDays: number | undefined, timezone: string): PointsDto {
  const days = normalizeDays(requestedDays)
  const accounts = db
    .prepare('SELECT id, name, points, lifetime_points, points_updated_at FROM accounts ORDER BY created_at ASC, rowid ASC')
    .all() as PointsAccountRow[]

  const snapshots = db
    .prepare('SELECT * FROM points_snapshots ORDER BY captured_at ASC, id ASC')
    .all() as SnapshotRow[]

  const todayKey = dateKeyInTimezone(new Date(), timezone)
  const startKey = shiftDateKey(todayKey, -(days - 1))
  const dates = dateKeyRange(startKey, todayKey)

  const snapshotsByAccount = new Map<string, SnapshotRow[]>()
  for (const snapshot of snapshots) {
    const list = snapshotsByAccount.get(snapshot.account_id) ?? []
    list.push(snapshot)
    snapshotsByAccount.set(snapshot.account_id, list)
  }

  const dailyByAccount = new Map<string, Map<string, number>>()
  for (const account of accounts) {
    const byDay = new Map<string, number>()
    for (const snapshot of snapshotsByAccount.get(account.id) ?? []) {
      const key = dateKeyInTimezone(snapshot.captured_at, timezone)
      byDay.set(key, snapshot.available)
    }
    dailyByAccount.set(account.id, byDay)
  }

  const runningTotals = new Map<string, number>()
  const series: PointsSeriesPoint[] = []
  for (const date of dates) {
    for (const account of accounts) {
      const value = dailyByAccount.get(account.id)?.get(date)
      if (value !== undefined) runningTotals.set(account.id, value)
    }
    if (runningTotals.size > 0) {
      let total = 0
      for (const value of runningTotals.values()) total += value
      series.push({ date, total })
    }
  }

  const accountDtos: PointsAccountDto[] = accounts.map((account) => {
    const byDay = dailyByAccount.get(account.id) ?? new Map<string, number>()
    const sparkline: { date: string; points: number }[] = []
    let last: number | null = null
    for (const date of dates) {
      const value = byDay.get(date)
      if (value !== undefined) last = value
      if (last !== null) sparkline.push({ date, points: last })
    }
    const first = sparkline[0]?.points
    const latest = sparkline[sparkline.length - 1]?.points ?? account.points
    return {
      accountId: account.id,
      name: account.name,
      points: account.points,
      lifetimePoints: account.lifetime_points,
      pointsUpdatedAt: account.points_updated_at,
      delta: first === undefined ? 0 : latest - first,
      sparkline,
    }
  })

  const recentRows = db
    .prepare(
      `SELECT s.id, s.account_id, s.captured_at, s.available, s.lifetime, s.source, a.name AS account_name
       FROM points_snapshots s JOIN accounts a ON a.id = s.account_id
       ORDER BY s.captured_at DESC, s.id DESC LIMIT 20`,
    )
    .all() as SnapshotRow[]
  const recentSnapshots: PointsSnapshotDto[] = recentRows.map((row) => ({
    id: row.id,
    accountId: row.account_id,
    accountName: row.account_name ?? '',
    capturedAt: row.captured_at,
    available: row.available,
    lifetime: row.lifetime,
    source: row.source,
  }))

  return {
    days,
    totalAvailable: accounts.reduce((sum, account) => sum + account.points, 0),
    totalLifetime: accounts.reduce((sum, account) => sum + account.lifetime_points, 0),
    series,
    accounts: accountDtos,
    recentSnapshots,
  }
}
