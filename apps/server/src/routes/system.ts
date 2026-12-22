import type { FastifyInstance } from 'fastify'
import { settingsUpdateInputSchema, type SettingsDto } from '@rewards-console/contracts'
import type { AppContext } from '../app-context'
import { parseInput } from '../lib/errors'
import { buildOverview } from '../services/overview'
import { getPoints, normalizeDays } from '../services/points'

function count(db: AppContext['db'], table: 'accounts' | 'runs' | 'schedules'): number {
  return (db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count
}

function settingsDto(ctx: AppContext, username: string): SettingsDto {
  const settings = ctx.settings.get()
  return {
    ...settings,
    version: ctx.config.version,
    user: { username },
    stats: {
      accounts: count(ctx.db, 'accounts'),
      runs: count(ctx.db, 'runs'),
      schedules: count(ctx.db, 'schedules'),
    },
    demoSeedAvailable: ctx.demoSeed.available(),
    liveDesktopUrl: ctx.config.liveDesktopUrl,
  }
}

export function registerSystemRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/health', async () => ({ ok: true, version: ctx.config.version }))

  app.get('/api/overview', async () => buildOverview(ctx))

  app.get('/api/points', async (request) => {
    const query = request.query as { days?: string }
    const parsed = query.days === undefined ? 30 : Number.parseInt(query.days, 10)
    return getPoints(ctx.db, Number.isFinite(parsed) ? normalizeDays(parsed) : 30, ctx.settings.get().timezone)
  })

  app.get('/api/settings', async (request) => settingsDto(ctx, request.authUser?.username ?? 'admin'))

  app.patch('/api/settings', async (request) => {
    const input = parseInput(settingsUpdateInputSchema, request.body)
    const before = ctx.settings.get()
    const next = ctx.settings.update(input)
    if (next.maxConcurrency !== before.maxConcurrency) ctx.runs.kick()
    return settingsDto(ctx, request.authUser?.username ?? 'admin')
  })

  app.post('/api/demo/seed', async () => ctx.demoSeed.seed())
}
