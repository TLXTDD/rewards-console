import { afterEach, describe, expect, it } from 'vitest'
import type { OverviewDto, PointsDto, RunDetailDto, RunDto } from '@rewards-console/contracts'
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

describe('运行管理器与测试运行器', () => {
  it('运行全部已启用的测试任务并更新积分，第二次运行时跳过已完成任务', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, { email: 'run@example.com' })
    await connectAccount(client, account.id)

    const started = await client.post('/api/runs', { accountId: account.id })
    expect(started.statusCode).toBe(201)
    const run = started.json<RunDto>()
    expect(run.trigger).toBe('manual')
    expect(run.taskIds).toEqual([
      'session.check',
      'rewards.daily',
      'rewards.search',
      'rewards.activities',
      'rewards.dailyTasks',
    ])

    const first = await waitForRun(testApp.ctx, run.id)
    expect(first.run.status).toBe('succeeded')
    expect(first.steps.map((step) => step.status)).toEqual(['success', 'success', 'success', 'success', 'success'])
    expect(first.run.summary).toContain('+103 积分')
    expect(first.steps[0]?.taskName).toBe('会话体检')
    expect(first.logs.length).toBeGreaterThan(8)
    expect(first.logs.some((log) => log.message.includes('每日活动完成'))).toBe(true)

    const afterFirst = testApp.ctx.accounts.getDto(account.id)
    expect(afterFirst.points).toBe(103)
    expect(afterFirst.lifetimePoints).toBe(103)
    expect(afterFirst.lastRunAt).toBeTruthy()

    const snapshotCount = (
      testApp.ctx.db.prepare('SELECT COUNT(*) AS count FROM points_snapshots WHERE account_id = ?').get(account.id) as {
        count: number
      }
    ).count
    expect(snapshotCount).toBe(1)
    const completionCount = (
      testApp.ctx.db.prepare('SELECT COUNT(*) AS count FROM completions WHERE account_id = ?').get(account.id) as {
        count: number
      }
    ).count
    expect(completionCount).toBe(5)

    const overview = await client.get('/api/overview')
    expect(overview.statusCode).toBe(200)
    const overviewBody = overview.json<OverviewDto>()
    expect(overviewBody.totalPoints).toBe(103)
    expect(overviewBody.accountCount).toBe(1)
    expect(overviewBody.connectedCount).toBe(1)
    expect(overviewBody.today.runCount).toBe(1)
    expect(overviewBody.today.succeeded).toBe(1)
    expect(new Set(overviewBody.todayByAccount[0]?.completedTaskIds)).toEqual(
      new Set(['session.check', 'rewards.daily', 'rewards.search', 'rewards.activities', 'rewards.dailyTasks']),
    )
    expect(overviewBody.recentRuns[0]?.id).toBe(run.id)

    const pointsResponse = await client.get('/api/points?days=7')
    expect(pointsResponse.statusCode).toBe(200)
    const points = pointsResponse.json<PointsDto>()
    expect(points.days).toBe(7)
    expect(points.totalAvailable).toBe(103)
    expect(points.accounts).toHaveLength(1)
    expect(points.series[points.series.length - 1]?.total).toBe(103)
    expect(points.recentSnapshots).toHaveLength(1)

    const secondStart = await client.post('/api/runs', { accountId: account.id })
    expect(secondStart.statusCode).toBe(201)
    const second = await waitForRun(testApp.ctx, secondStart.json<RunDto>().id)
    expect(second.run.status).toBe('succeeded')
    expect(second.steps.map((step) => step.status)).toEqual(['skipped', 'skipped', 'skipped', 'skipped', 'skipped'])
    expect(second.run.summary).toContain('跳过 5 项')
    expect(second.logs.some((log) => log.message.includes('今日已完成，跳过重复执行'))).toBe(true)
    expect(testApp.ctx.accounts.getDto(account.id).points).toBe(103)
    expect(
      (testApp.ctx.db.prepare('SELECT COUNT(*) AS count FROM completions WHERE account_id = ?').get(account.id) as { count: number }).count,
    ).toBe(5)
  })

  it('未连接账号进入 needs_human，连接后可继续运行', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, { email: 'human@example.com' })

    const firstStart = await client.post('/api/runs', { accountId: account.id })
    expect(firstStart.statusCode).toBe(201)
    const first = await waitForRun(testApp.ctx, firstStart.json<RunDto>().id)
    expect(first.run.status).toBe('needs_human')
    expect(first.run.needsHumanReason).toContain('尚未连接')
    expect(first.steps.every((step) => step.status === 'skipped')).toBe(true)
    expect(testApp.ctx.accounts.getDto(account.id).sessionState).toBe('needs_human')

    const connect = await client.post(`/api/accounts/${account.id}/connect`)
    expect(connect.statusCode).toBe(200)
    expect(testApp.ctx.accounts.getDto(account.id).sessionState).toBe('connected')

    const retryStart = await client.post(`/api/runs/${first.run.id}/retry`)
    expect(retryStart.statusCode).toBe(201)
    const retryRun = retryStart.json<RunDto>()
    expect(retryRun.trigger).toBe('retry')
    expect(retryRun.id).not.toBe(first.run.id)
    const retried = await waitForRun(testApp.ctx, retryRun.id)
    expect(retried.run.status).toBe('succeeded')
    expect(retried.steps.every((step) => step.status === 'success')).toBe(true)
    expect(testApp.ctx.accounts.getDto(account.id).points).toBe(103)
  })

  it('同一账号同时只允许一个活动运行，支持取消，并在重试时创建新运行', async () => {
    testApp = await createTestApp({ fakeDelayMs: 20 })
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, { email: 'cancel@example.com' })
    await connectAccount(client, account.id)

    const started = await client.post('/api/runs', { accountId: account.id })
    expect(started.statusCode).toBe(201)
    const run = started.json<RunDto>()

    const busy = await client.post('/api/runs', { accountId: account.id })
    expect(busy.statusCode).toBe(409)
    expect(busy.json().error.code).toBe('ACCOUNT_BUSY')

    await waitFor(() => testApp!.ctx.runs.getDetail(run.id).run.status === 'running')
    const cancel = await client.post(`/api/runs/${run.id}/cancel`)
    expect(cancel.statusCode).toBe(200)

    const cancelled = await waitForRun(testApp!.ctx, run.id)
    expect(cancelled.run.status).toBe('cancelled')
    expect(cancelled.steps.some((step) => step.status === 'cancelled')).toBe(true)
    expect(cancelled.logs.some((log) => log.message.includes('取消'))).toBe(true)

    const cancelAgain = await client.post(`/api/runs/${run.id}/cancel`)
    expect(cancelAgain.statusCode).toBe(409)
    expect(cancelAgain.json().error.code).toBe('RUN_NOT_ACTIVE')

    const retried = await client.post(`/api/runs/${run.id}/retry`)
    expect(retried.statusCode).toBe(201)
    const retriedRun = retried.json<RunDto>()
    expect(retriedRun.trigger).toBe('retry')
    expect(retriedRun.id).not.toBe(run.id)
    const retriedDetail = await waitForRun(testApp.ctx, retriedRun.id)
    expect(retriedDetail.run.status).toBe('succeeded')
    expect(testApp.ctx.accounts.getDto(account.id).points).toBe(103)
  })

  it('提供包含步骤与 SSE 快照的运行详情', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, { email: 'detail@example.com' })
    await connectAccount(client, account.id)
    const started = await client.post('/api/runs', { accountId: account.id })
    const detail = await waitForRun(testApp.ctx, started.json<RunDto>().id)

    const response = await client.get(`/api/runs/${detail.run.id}`)
    expect(response.statusCode).toBe(200)
    const body = response.json<RunDetailDto>()
    expect(body.run.id).toBe(detail.run.id)
    expect(body.steps).toHaveLength(5)
    expect(body.logs.length).toBe(detail.logs.length)

    const missing = await client.get('/api/runs/run_missing')
    expect(missing.statusCode).toBe(404)
  })

  it('多账号批次提交部分失败时保留成功队列，并返回失败原因', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const active = await createAccount(client, { name: '可运行账号', email: 'batch-ok@example.com' })
    const disabled = await createAccount(client, { name: '已停用账号', email: 'batch-disabled@example.com' })
    await connectAccount(client, active.id)
    await connectAccount(client, disabled.id)
    const patched = await client.patch(`/api/accounts/${disabled.id}`, { enabled: false })
    expect(patched.statusCode).toBe(200)

    const invalid = await client.post('/api/runs/batch', { accountIds: [] })
    expect(invalid.statusCode).toBe(400)

    const submitted = await client.post('/api/runs/batch', {
      accountIds: [active.id, disabled.id],
      taskIds: ['session.check'],
    })
    expect(submitted.statusCode).toBe(201)
    const result = submitted.json<{
      batchId: string | null
      runs: RunDto[]
      failures: { accountId: string; code: string; message: string }[]
    }>()
    expect(result.batchId).toBeTruthy()
    expect(result.runs).toHaveLength(1)
    expect(result.runs[0]).toMatchObject({ accountId: active.id, batchId: result.batchId, trigger: 'manual' })
    expect(result.failures).toHaveLength(1)
    expect(result.failures[0]).toMatchObject({ accountId: disabled.id, code: 'ACCOUNT_DISABLED' })
    const finished = await waitForRun(testApp.ctx, result.runs[0]!.id)
    expect(finished.run.status).toBe('succeeded')
  })
})
