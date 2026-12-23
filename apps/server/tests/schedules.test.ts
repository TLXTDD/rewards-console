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
      randomWindowMinutes: 0,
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
      randomWindowMinutes: 0,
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

  it('随机错峰窗口为每个账号分配不同时间，到点后错峰触发并共享同一批次', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const first = await createAccount(client, { name: '小满', email: 'stagger-a@example.com' })
    const second = await createAccount(client, { name: '林溪', email: 'stagger-b@example.com' })
    await connectAccount(client, first.id)
    await connectAccount(client, second.id)

    const created = await client.post('/api/schedules', {
      name: '随机晨间巡航',
      cronExpr: '0 8 * * *',
      timezone: 'Asia/Shanghai',
      accountIds: [first.id, second.id],
      taskIds: ['session.check'],
      // 3 秒窗口：两个账号的偏移落在不同秒，且测试无需等待数十分钟。
      randomWindowMinutes: 0.05,
    })
    expect(created.statusCode).toBe(201)
    const schedule = created.json<ScheduleDto>()
    expect(schedule.randomWindowMinutes).toBe(0.05)
    expect(schedule.accountNextRuns).toHaveLength(2)
    const previewTimes = schedule.accountNextRuns.map((item) => Date.parse(item.runAt))
    expect(new Set(previewTimes).size).toBe(2)
    expect(Math.max(...previewTimes) - Math.min(...previewTimes)).toBeGreaterThanOrEqual(1000)
    expect(Math.max(...previewTimes) - Math.min(...previewTimes)).toBeLessThanOrEqual(3000)
    expect(schedule.nextRunAt).toBe(schedule.accountNextRuns[0]?.runAt)
    // 预览是确定的：重复读取不会变成另一组时间。
    const listed = (await client.get('/api/schedules')).json<ScheduleDto[]>()
    expect(listed[0]?.accountNextRuns).toEqual(schedule.accountNextRuns)

    // 用未来 1 秒作为基准触发，先观察 pending 账号各自的 run_at，再等定时扫描逐个入队。
    const baseAt = new Date(Date.now() + 1000)
    const occurrence = testApp.ctx.schedules.scheduleOccurrence(schedule.id, baseAt)
    expect(occurrence).toEqual({ queued: 2, skipped: 0 })
    const pending = testApp.ctx.db
      .prepare(
        "SELECT account_id, run_at, batch_id, status FROM scheduled_account_runs WHERE schedule_id = ? ORDER BY run_at ASC",
      )
      .all(schedule.id) as { account_id: string; run_at: string; batch_id: string; status: string }[]
    expect(pending).toHaveLength(2)
    expect(new Set(pending.map((item) => item.batch_id)).size).toBe(1)
    expect(new Set(pending.map((item) => item.run_at)).size).toBe(2)
    const baseMs = Math.floor(baseAt.getTime() / 1000) * 1000
    for (const item of pending) {
      const at = Date.parse(item.run_at)
      expect(at).toBeGreaterThanOrEqual(baseMs)
      expect(at).toBeLessThanOrEqual(baseMs + 3000)
    }
    const previewDuring = (await client.get('/api/schedules')).json<ScheduleDto[]>()[0]!
    expect(previewDuring.accountNextRuns.map((item) => item.runAt)).toEqual(pending.map((item) => item.run_at))

    await waitFor(
      () => testApp!.ctx.runs.listRuns({ limit: 20 }).filter((run) => run.scheduleId === schedule.id).length === 2,
      7000,
      40,
    )
    const runs = testApp.ctx.runs.listRuns({ limit: 20 }).filter((run) => run.scheduleId === schedule.id)
    expect(runs).toHaveLength(2)
    expect(runs.every((run) => run.trigger === 'schedule')).toBe(true)
    expect(new Set(runs.map((run) => run.batchId))).toEqual(new Set(pending.map((item) => item.batch_id)))
    const createdAt = runs.map((run) => Date.parse(run.createdAt)).sort((a, b) => a - b)
    expect(createdAt[1]! - createdAt[0]!).toBeGreaterThanOrEqual(250)
    for (const run of runs) {
      const result = await waitForRun(testApp.ctx, run.id)
      expect(result.run.status).toBe('succeeded')
    }
    await waitFor(() => {
      const batch = testApp!.ctx.db
        .prepare('SELECT notified_at, completed_at FROM run_batches WHERE id = ?')
        .get(pending[0]!.batch_id) as { notified_at: string | null; completed_at: string | null } | undefined
      return Boolean(batch?.completed_at && batch.notified_at)
    }, 4000, 25)
    expect(
      (
        testApp.ctx.db
          .prepare("SELECT COUNT(*) AS count FROM scheduled_account_runs WHERE schedule_id = ? AND status = 'pending'")
          .get(schedule.id) as { count: number }
      ).count,
    ).toBe(0)
    await client.del(`/api/schedules/${schedule.id}`)
  }, 12_000)

  it('停用或删除计划会取消尚未触发的随机账号', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, { email: 'pending-cancel@example.com' })
    await connectAccount(client, account.id)
    const created = await client.post('/api/schedules', {
      name: '待取消计划',
      cronExpr: '0 8 * * *',
      timezone: 'Asia/Shanghai',
      accountIds: [account.id],
      taskIds: ['session.check'],
      randomWindowMinutes: 1,
    })
    expect(created.statusCode).toBe(201)
    const schedule = created.json<ScheduleDto>()
    const occurrence = testApp.ctx.schedules.scheduleOccurrence(schedule.id, new Date(Date.now() + 60_000))
    expect(occurrence.queued).toBe(1)
    const pendingBefore = testApp.ctx.db
      .prepare("SELECT batch_id, status FROM scheduled_account_runs WHERE schedule_id = ?")
      .all(schedule.id) as { batch_id: string; status: string }[]
    expect(pendingBefore).toHaveLength(1)
    expect(pendingBefore[0]?.status).toBe('pending')

    const disabled = await client.patch(`/api/schedules/${schedule.id}`, { enabled: false })
    expect(disabled.statusCode).toBe(200)
    const pendingAfter = testApp.ctx.db
      .prepare('SELECT status, reason FROM scheduled_account_runs WHERE schedule_id = ?')
      .all(schedule.id) as { status: string; reason: string | null }[]
    expect(pendingAfter).toHaveLength(1)
    expect(pendingAfter[0]?.status).toBe('cancelled')
    expect(pendingAfter[0]?.reason).toContain('停用')
    expect(testApp.ctx.runs.listRuns({ accountId: account.id })).toHaveLength(0)

    const batch = testApp.ctx.db
      .prepare('SELECT completed_at, notified_at FROM run_batches WHERE id = ?')
      .get(pendingBefore[0]!.batch_id) as { completed_at: string | null; notified_at: string | null } | undefined
    expect(batch?.completed_at).toBeTruthy()
    expect(batch?.notified_at).toBeTruthy()
  })
})
