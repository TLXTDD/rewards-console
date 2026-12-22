import { afterEach, describe, expect, it } from 'vitest'
import type { RunDto, ScheduleDto } from '@rewards-console/contracts'
import {
  clientFor,
  connectAccount,
  createAccount,
  createTestApp,
  setupAdmin,
  waitFor,
  waitForRun,
  type TestApp,
} from './helpers'

let testApp: TestApp | undefined

afterEach(async () => {
  if (testApp) {
    await testApp.close()
    testApp = undefined
  }
})

describe('计划', () => {
  it('校验 cron/时区，并且只为已连接账号排队运行', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const first = await createAccount(client, { email: 'schedule-a@example.com' })
    const second = await createAccount(client, { email: 'schedule-b@example.com' })
    await createAccount(client, { email: 'schedule-c@example.com' }) // 保持未连接状态
    await connectAccount(client, first.id)
    await connectAccount(client, second.id)

    const invalidCron = await client.post('/api/schedules', {
      name: '错误',
      cronExpr: 'not a cron',
      timezone: 'Asia/Shanghai',
    })
    expect(invalidCron.statusCode).toBe(400)
    expect(invalidCron.json().error.code).toBe('INVALID_CRON')

    const invalidTimezone = await client.post('/api/schedules', {
      name: '错误',
      cronExpr: '0 8 * * *',
      timezone: 'Mars/Olympus',
    })
    expect(invalidTimezone.statusCode).toBe(400)
    expect(invalidTimezone.json().error.code).toBe('INVALID_TIMEZONE')

    const unknownAccount = await client.post('/api/schedules', {
      name: '错误',
      cronExpr: '0 8 * * *',
      timezone: 'Asia/Shanghai',
      accountIds: ['acc_not_real'],
    })
    expect(unknownAccount.statusCode).toBe(400)
    expect(unknownAccount.json().error.code).toBe('UNKNOWN_ACCOUNT')

    const created = await client.post('/api/schedules', {
      name: '每日早晨巡航',
      cronExpr: '0 8 * * *',
      timezone: 'Asia/Shanghai',
      accountIds: [],
      taskIds: [],
    })
    expect(created.statusCode).toBe(201)
    const schedule = created.json<ScheduleDto>()
    expect(schedule).toMatchObject({
      name: '每日早晨巡航',
      cronExpr: '0 8 * * *',
      timezone: 'Asia/Shanghai',
      enabled: true,
      accountIds: [],
      taskIds: [],
    })
    expect(schedule.nextRunAt).toBeTruthy()
    expect(Date.parse(schedule.nextRunAt!)).toBeGreaterThan(Date.now())
    expect(new Date(schedule.nextRunAt!).getUTCHours()).toBe(0) // Asia/Shanghai 的 08:00 对应 UTC 的 00:00

    const listed = await client.get('/api/schedules')
    expect(listed.statusCode).toBe(200)
    expect(listed.json<ScheduleDto[]>()).toHaveLength(1)
    const nextBefore = listed.json<ScheduleDto[]>()[0]!.nextRunAt

    const triggered = await client.post(`/api/schedules/${schedule.id}/trigger`)
    expect(triggered.statusCode).toBe(200)
    expect(triggered.json()).toEqual({ queued: 2, skipped: 1 })

    const runs = testApp.ctx.runs.listRuns({ limit: 10 })
    expect(runs).toHaveLength(2)
    expect(runs.every((run) => run.trigger === 'schedule')).toBe(true)
    expect(runs.every((run) => run.scheduleId === schedule.id)).toBe(true)
    const results = await Promise.all(runs.map((run) => waitForRun(testApp!.ctx, run.id)))
    expect(results.every((result) => result.run.status === 'succeeded')).toBe(true)
    expect(results.every((result) => result.steps.length === 5)).toBe(true)

    const listedAfterTrigger = (await client.get('/api/schedules')).json<ScheduleDto[]>()
    expect(listedAfterTrigger[0]?.nextRunAt).toBe(nextBefore)
    expect(listedAfterTrigger[0]?.lastRunAt).toBeTruthy()

    const patched = await client.patch(`/api/schedules/${schedule.id}`, {
      name: '只跑晨间搜索',
      cronExpr: '30 7 * * *',
      accountIds: [first.id],
      taskIds: ['rewards.search', 'session.check'],
    })
    expect(patched.statusCode).toBe(200)
    expect(patched.json<ScheduleDto>()).toMatchObject({
      name: '只跑晨间搜索',
      cronExpr: '30 7 * * *',
      accountIds: [first.id],
      taskIds: ['session.check', 'rewards.search'],
    })
    expect(patched.json<ScheduleDto>().nextRunAt).not.toBe(nextBefore)

    const triggerAfterPatch = await client.post(`/api/schedules/${schedule.id}/trigger`)
    expect(triggerAfterPatch.json()).toEqual({ queued: 1, skipped: 0 })
    const latestRun = testApp.ctx.runs.listRuns({ limit: 1 })[0]!
    expect(latestRun.accountId).toBe(first.id)
    expect(latestRun.taskIds).toEqual(['session.check', 'rewards.search'])
    await waitForRun(testApp.ctx, latestRun.id)

    const deleted = await client.del(`/api/schedules/${schedule.id}`)
    expect(deleted.statusCode).toBe(200)
    expect((await client.get('/api/schedules')).json<ScheduleDto[]>()).toEqual([])
    expect((await client.post(`/api/schedules/${schedule.id}/trigger`)).statusCode).toBe(404)
  })

  it('自动触发已启用的 cron 定时器，停用后不再触发', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, { email: 'cron-live@example.com' })
    await connectAccount(client, account.id)

    const created = await client.post('/api/schedules', {
      name: '每秒测试',
      cronExpr: '* * * * * *',
      timezone: 'Asia/Shanghai',
      accountIds: [account.id],
      taskIds: ['session.check'],
    })
    expect(created.statusCode).toBe(201)
    const schedule = created.json<ScheduleDto>()

    await waitFor(() => testApp!.ctx.runs.listRuns({ accountId: account.id }).length >= 1, 5000, 50)
    const firstRun = testApp.ctx.runs.listRuns({ accountId: account.id })[0] as RunDto
    expect(firstRun.trigger).toBe('schedule')
    expect(firstRun.scheduleId).toBe(schedule.id)
    await waitForRun(testApp.ctx, firstRun.id)

    const disabled = await client.patch(`/api/schedules/${schedule.id}`, { enabled: false })
    expect(disabled.statusCode).toBe(200)
    expect(disabled.json<ScheduleDto>().enabled).toBe(false)
    expect(disabled.json<ScheduleDto>().nextRunAt).toBeNull()

    // 先让已排队的触发落定，再确认没有其它任务被排期。
    const existing = testApp.ctx.runs.listRuns({ accountId: account.id, limit: 50 })
    for (const run of existing) await waitForRun(testApp.ctx, run.id)
    const countAfterDisable = testApp.ctx.runs.listRuns({ accountId: account.id, limit: 100 }).length
    await new Promise((resolve) => setTimeout(resolve, 1400))
    expect(testApp.ctx.runs.listRuns({ accountId: account.id, limit: 100 }).length).toBe(countAfterDisable)
  })
})
