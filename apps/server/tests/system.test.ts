import { afterEach, describe, expect, it } from 'vitest'
import type { AccountDto, OverviewDto, PointsDto, ScheduleDto, SettingsDto } from '@rewards-console/contracts'
import { clientFor, createTestApp, setupAdmin, type TestApp } from './helpers'

let testApp: TestApp | undefined

afterEach(async () => {
  if (testApp) {
    await testApp.close()
    testApp = undefined
  }
})

describe('设置、演示数据、总览与积分', () => {
  it('公开返回健康检查，认证后可读取默认设置', async () => {
    testApp = await createTestApp()
    const health = await testApp.app.inject({ method: 'GET', url: '/api/health' })
    expect(health.statusCode).toBe(200)
    expect(health.json()).toMatchObject({ ok: true })

    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const settings = await client.get('/api/settings')
    expect(settings.statusCode).toBe(200)
    expect(settings.json<SettingsDto>()).toMatchObject({
      mode: 'demo',
      timezone: 'Asia/Shanghai',
      maxConcurrency: 1,
      user: { username: 'admin' },
      stats: { accounts: 0, runs: 0, schedules: 0 },
      demoSeedAvailable: true,
      liveDesktopUrl: null,
    })
  })

  it('在远程桌面部署下向设置接口提供 noVNC 登录地址', async () => {
    testApp = await createTestApp({ liveDesktopUrl: 'http://127.0.0.1:6080/vnc.html?autoconnect=true&resize=scale' })
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)

    const settings = await client.get('/api/settings')
    expect(settings.statusCode).toBe(200)
    expect(settings.json<SettingsDto>().liveDesktopUrl).toBe(
      'http://127.0.0.1:6080/vnc.html?autoconnect=true&resize=scale',
    )
  })

  it('拒绝把非 http(s) 的 LIVE_DESKTOP_URL 暴露给前端', async () => {
    testApp = await createTestApp({ liveDesktopUrl: 'javascript:alert(1)' })
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)

    const settings = await client.get('/api/settings')
    expect(settings.statusCode).toBe(200)
    expect(settings.json<SettingsDto>().liveDesktopUrl).toBeNull()
  })

  it('生成自洽的演示工作区，且只允许在空工作区载入', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)

    const seeded = await client.post('/api/demo/seed')
    expect(seeded.statusCode).toBe(200)
    expect(seeded.json()).toMatchObject({ seeded: true, accounts: 3, runs: 15, snapshots: 90, schedules: 2 })

    const again = await client.post('/api/demo/seed')
    expect(again.statusCode).toBe(409)
    expect(again.json().error.code).toBe('DEMO_SEED_UNAVAILABLE')

    const accounts = (await client.get('/api/accounts')).json<AccountDto[]>()
    expect(accounts.map((account) => account.name)).toEqual(['陈一', '林溪', '小满'])
    expect(accounts.map((account) => account.sessionState)).toEqual(['connected', 'connected', 'needs_human'])
    expect(accounts.map((account) => account.points)).toEqual([6840, 5230, 3970])
    expect(accounts.every((account) => account.email.endsWith('@example.com'))).toBe(true)
    expect(accounts.every((account) => account.enabledTaskCount === 5)).toBe(true)
    expect(accounts.every((account) => account.lastRunAt)).toBe(true)

    const runs = (await client.get('/api/runs?limit=100')).json<Array<{ status: string; trigger: string }>>()
    expect(runs).toHaveLength(15)
    expect(runs.filter((run) => run.status === 'succeeded')).toHaveLength(11)
    expect(runs.filter((run) => run.status === 'partial')).toHaveLength(2)
    expect(runs.filter((run) => run.status === 'failed')).toHaveLength(1)
    expect(runs.filter((run) => run.status === 'needs_human')).toHaveLength(1)
    expect(runs.every((run) => run.trigger === 'schedule')).toBe(true)

    const schedules = (await client.get('/api/schedules')).json<ScheduleDto[]>()
    expect(schedules.map((schedule) => schedule.name)).toEqual(['每日早晨巡航', '午间轻量补跑'])
    expect(schedules.every((schedule) => schedule.enabled === true)).toBe(true)
    expect(schedules.every((schedule) => schedule.nextRunAt)).toBe(true)
    expect(schedules[1]?.taskIds).toEqual(['session.check', 'rewards.search'])

    const overview = (await client.get('/api/overview')).json<OverviewDto>()
    expect(overview.accountCount).toBe(3)
    expect(overview.connectedCount).toBe(2)
    expect(overview.needsHumanCount).toBe(1)
    expect(overview.totalPoints).toBe(16040)
    expect(overview.attention).toHaveLength(1)
    expect(overview.attention[0]?.name).toBe('小满')
    expect(overview.recentRuns).toHaveLength(6)
    // 下次计划取决于当前时刻：08:00 之后、12:30 之前是「午间轻量补跑」，其余时段是次日「每日早晨巡航」。
    const expectedNext = [...schedules]
      .filter((schedule) => schedule.enabled && schedule.nextRunAt)
      .sort((a, b) => (a.nextRunAt! < b.nextRunAt! ? -1 : 1))[0]
    expect(['每日早晨巡航', '午间轻量补跑']).toContain(expectedNext?.name)
    expect(overview.nextSchedule?.name).toBe(expectedNext?.name)
    expect(overview.today.runCount).toBe(0)
    expect(overview.successRate7d).toBe(73)

    const points = (await client.get('/api/points?days=30')).json<PointsDto>()
    expect(points.days).toBe(30)
    expect(points.totalAvailable).toBe(16040)
    expect(points.accounts).toHaveLength(3)
    expect(points.accounts.map((account) => account.points)).toEqual([6840, 5230, 3970])
    expect(points.series.length).toBe(30)
    expect(points.series[points.series.length - 1]?.total).toBe(16040)
    expect(points.series[0]?.total).toBeLessThan(16040)
    expect(points.recentSnapshots).toHaveLength(20)
    expect(points.accounts.every((account) => account.delta > 0)).toBe(true)
    expect(points.accounts.every((account) => account.sparkline.length === 30)).toBe(true)

    const settings = (await client.get('/api/settings')).json<SettingsDto>()
    expect(settings).toMatchObject({
      stats: { accounts: 3, runs: 15, schedules: 2 },
      demoSeedAvailable: false,
    })
  })

  it('校验设置修改，切换模式时重置会话，并保持配置合理', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    await client.post('/api/demo/seed')

    const badTimezone = await client.patch('/api/settings', { timezone: 'Nowhere/City' })
    expect(badTimezone.statusCode).toBe(400)
    expect(badTimezone.json().error.code).toBe('INVALID_TIMEZONE')

    const badConcurrency = await client.patch('/api/settings', { maxConcurrency: 9 })
    expect(badConcurrency.statusCode).toBe(400)

    const concurrency = await client.patch('/api/settings', { maxConcurrency: 2 })
    expect(concurrency.statusCode).toBe(200)
    expect(concurrency.json<SettingsDto>().maxConcurrency).toBe(2)

    const toLive = await client.patch('/api/settings', { mode: 'live' })
    expect(toLive.statusCode).toBe(200)
    expect(toLive.json<SettingsDto>().mode).toBe('live')
    const accountsAfterLive = (await client.get('/api/accounts')).json<AccountDto[]>()
    expect(accountsAfterLive.every((account) => account.sessionState === 'unlinked')).toBe(true)
    expect(accountsAfterLive.some((account) => account.sessionMessage.includes('真实模式'))).toBe(true)
    expect((await client.get('/api/settings')).json<SettingsDto>().demoSeedAvailable).toBe(false)

    const backToDemo = await client.patch('/api/settings', { mode: 'demo' })
    expect(backToDemo.statusCode).toBe(200)
    const accountsAfterDemo = (await client.get('/api/accounts')).json<AccountDto[]>()
    expect(accountsAfterDemo.every((account) => account.sessionState === 'unlinked')).toBe(true)
    expect(accountsAfterDemo.some((account) => account.sessionMessage.includes('演示模式'))).toBe(true)
  })
})
