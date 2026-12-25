import { afterEach, describe, expect, it } from 'vitest'
import type { ScheduleDto } from '@rewards-console/contracts'
import {
  clientFor,
  connectAccount,
  createAccount,
  createTestApp,
  setupAdmin,
  waitForRun,
  type TestApp,
  type TestClient,
} from './helpers'

let testApp: TestApp | undefined

afterEach(async () => {
  if (testApp) {
    await testApp.close()
    testApp = undefined
  }
})

async function createReloginSchedule(
  client: TestClient,
  accountId: string,
  input: { name?: string; taskIds?: string[]; randomWindowMinutes?: number } = {},
): Promise<ScheduleDto> {
  const response = await client.post('/api/schedules', {
    name: input.name ?? '自动重新登录测试计划',
    cronExpr: '0 8 * * *',
    timezone: 'Asia/Shanghai',
    accountIds: [accountId],
    taskIds: input.taskIds ?? ['session.check', 'rewards.search'],
    randomWindowMinutes: input.randomWindowMinutes ?? 0,
  })
  if (response.statusCode !== 201) {
    throw new Error(`create schedule failed: ${response.statusCode} ${response.body}`)
  }
  return response.json<ScheduleDto>()
}

function triggeredRunId(app: TestApp, scheduleId: string): string {
  const row = app.ctx.db
    .prepare("SELECT run_id FROM scheduled_account_runs WHERE schedule_id = ? AND status = 'triggered'")
    .get(scheduleId) as { run_id: string | null } | undefined
  if (!row?.run_id) throw new Error('No triggered scheduled run found')
  return row.run_id
}

async function runOccurrenceNow(scheduleId: string): Promise<string> {
  if (!testApp) throw new Error('test app not ready')
  expect(testApp.ctx.schedules.scheduleOccurrence(scheduleId, new Date())).toEqual({ queued: 1, skipped: 0 })
  testApp.ctx.schedules.processDueScheduledRuns()
  const runId = triggeredRunId(testApp, scheduleId)
  return runId
}

describe('计划运行中的自动重新登录', () => {
  it('运行中检测到掉登录：自动重新登录并重试当前任务，同一次运行只尝试一次', async () => {
    testApp = await createTestApp({ fakeDelayMs: 5 })
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, {
      name: 'Alice',
      email: 'relogin-success@example.com',
      password: 'saved-password',
    })
    expect(account.hasPassword).toBe(true)
    await connectAccount(client, account.id)
    testApp.runtime.enableAutoRelogin()
    testApp.runtime.expireLoginOnce(account.id, 1)

    const schedule = await createReloginSchedule(client, account.id)
    const runId = await runOccurrenceNow(schedule.id)
    const detail = await waitForRun(testApp.ctx, runId, 6_000)

    expect(detail.run.trigger).toBe('schedule')
    expect(detail.run.status).toBe('succeeded')
    expect(detail.steps.map((step) => step.status)).toEqual(['success', 'success'])
    expect(detail.run.summary).toBe('完成 2 项任务，+3 积分')
    expect(testApp.runtime.reloginCalls).toEqual([account.id])

    const messages = detail.logs.map((log) => log.message)
    expect(messages.filter((message) => message === '检测到登录失效，正在尝试自动重新登录…')).toHaveLength(1)
    expect(messages.filter((message) => message.includes('自动重新登录成功，正在重试当前任务'))).toHaveLength(1)
    expect(messages.some((message) => message.includes('已自动重新登录，当前可用积分 0'))).toBe(true)
    expect(messages.filter((message) => message.includes('浏览器尚未登录 Microsoft Rewards'))).toHaveLength(1)
    // 重试同一个步骤，不会重复写“开始”日志
    expect(messages.filter((message) => message.includes('开始 · 会话体检'))).toHaveLength(1)

    const refreshed = testApp.ctx.accounts.getDto(account.id)
    expect(refreshed.sessionState).toBe('connected')
    expect(refreshed.sessionMessage).toContain('自动重新登录成功')
    expect(refreshed.points).toBe(3)
    expect(
      testApp.ctx.db
        .prepare('SELECT status FROM scheduled_account_runs WHERE schedule_id = ?')
        .get(schedule.id),
    ).toEqual({ status: 'triggered' })
  })

  it('运行中自动重新登录失败（需要验证码/二次验证）：转为待人工处理，不再自动重试', async () => {
    testApp = await createTestApp({ fakeDelayMs: 5 })
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    await client.patch('/api/settings', { language: 'en-US' })
    const account = await createAccount(client, {
      name: 'Alice',
      email: 'relogin-challenge@example.com',
      password: 'saved-password',
    })
    await connectAccount(client, account.id)
    testApp.runtime.enableAutoRelogin()
    testApp.runtime.expireLoginOnce(account.id, 1)
    const challengeMessage =
      'Automatic re-login requires a verification code or two-step verification and could not finish automatically. Connect the account manually to complete verification.'
    testApp.runtime.reloginOutcome = { ok: false, reason: 'challenge', message: challengeMessage }

    const schedule = await createReloginSchedule(client, account.id)
    const runId = await runOccurrenceNow(schedule.id)
    const detail = await waitForRun(testApp.ctx, runId, 6_000)

    expect(detail.run.status).toBe('needs_human')
    expect(detail.run.summary).toBe('Waiting for manual attention')
    expect(detail.run.needsHumanReason).toBe(challengeMessage)
    expect(detail.run.error).toBe(challengeMessage)
    expect(detail.steps.map((step) => step.status)).toEqual(['needs_human', 'skipped'])
    expect(testApp.runtime.reloginCalls).toEqual([account.id])
    const messages = detail.logs.map((log) => log.message)
    expect(messages).toContain('Sign-in expired; attempting automatic re-login…')
    expect(messages).toContain(challengeMessage)
    expect(messages.some((message) => message.includes('retrying the current task'))).toBe(false)
    expect(messages.filter((message) => message.includes('The browser is not signed in to Microsoft Rewards'))).toHaveLength(1)
    const refreshed = testApp.ctx.accounts.getDto(account.id)
    expect(refreshed.sessionState).toBe('needs_human')
    expect(refreshed.sessionMessage).toBe(challengeMessage)
  })

  it('自动重新登录成功但重试同任务再次掉登录：本次运行不再尝试第二次', async () => {
    testApp = await createTestApp({ fakeDelayMs: 5 })
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, {
      name: 'Alice',
      email: 'relogin-twice@example.com',
      password: 'saved-password',
    })
    await connectAccount(client, account.id)
    testApp.runtime.enableAutoRelogin()
    testApp.runtime.expireLoginOnce(account.id, 2)

    const schedule = await createReloginSchedule(client, account.id, { taskIds: ['session.check'] })
    const runId = await runOccurrenceNow(schedule.id)
    const detail = await waitForRun(testApp.ctx, runId, 6_000)

    expect(detail.run.status).toBe('needs_human')
    expect(detail.steps[0]?.status).toBe('needs_human')
    expect(testApp.runtime.reloginCalls).toEqual([account.id])
    const messages = detail.logs.map((log) => log.message)
    expect(messages.filter((message) => message === '检测到登录失效，正在尝试自动重新登录…')).toHaveLength(1)
    expect(messages.filter((message) => message.includes('自动重新登录成功，正在重试当前任务'))).toHaveLength(1)
    // 两次执行各写一条任务日志，最后 needs_human 分支再记录一次最终原因。
    expect(messages.filter((message) => message.includes('浏览器尚未登录 Microsoft Rewards'))).toHaveLength(3)
    expect(testApp.ctx.accounts.getDto(account.id).sessionState).toBe('needs_human')
  })

  it('计划预检查：待人工账号在保存密码且自动登录开启时纳入计划，到点先自动重新登录再执行', async () => {
    testApp = await createTestApp({ fakeDelayMs: 5 })
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, {
      name: 'Alice',
      email: 'relogin-precheck@example.com',
      password: 'saved-password',
    })
    await connectAccount(client, account.id)
    testApp.ctx.accounts.setSessionState(account.id, 'needs_human', '上次运行检测到登录失效', { checkedNow: true })
    testApp.runtime.enableAutoRelogin()

    const schedule = await createReloginSchedule(client, account.id)
    // 计划预览也应包含可在运行时自动恢复的账号
    expect(schedule.accountNextRuns.map((item) => item.accountId)).toEqual([account.id])
    expect(schedule.nextRunAt).toBe(schedule.accountNextRuns[0]?.runAt)

    const runId = await runOccurrenceNow(schedule.id)
    const detail = await waitForRun(testApp.ctx, runId, 6_000)
    expect(detail.run.status).toBe('succeeded')
    expect(detail.steps.map((step) => step.status)).toEqual(['success', 'success'])
    expect(testApp.runtime.reloginCalls).toEqual([account.id])
    const messages = detail.logs.map((log) => log.message)
    expect(messages.filter((message) => message === '检测到登录失效，正在尝试自动重新登录…')).toHaveLength(1)
    expect(messages.some((message) => message.includes('自动重新登录成功，正在重试当前任务'))).toBe(false)
    const refreshed = testApp.ctx.accounts.getDto(account.id)
    expect(refreshed.sessionState).toBe('connected')
    expect(refreshed.points).toBe(3)
    expect(
      testApp.ctx.db
        .prepare('SELECT status, reason FROM scheduled_account_runs WHERE schedule_id = ?')
        .get(schedule.id),
    ).toEqual({ status: 'triggered', reason: null })
  })

  it('计划预检查自动重新登录失败：运行待人工处理、所有步骤跳过且不创建任务执行', async () => {
    testApp = await createTestApp({ fakeDelayMs: 5 })
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, {
      name: 'Alice',
      email: 'relogin-precheck-fail@example.com',
      password: 'saved-password',
    })
    await connectAccount(client, account.id)
    testApp.ctx.accounts.setSessionState(account.id, 'needs_human', '会话已过期', { checkedNow: true })
    testApp.runtime.enableAutoRelogin()
    const failureMessage = '自动重新登录失败：Microsoft 提示账号或密码不正确'
    testApp.runtime.reloginOutcome = { ok: false, reason: 'sign_in_failed', message: failureMessage }

    const schedule = await createReloginSchedule(client, account.id)
    const runId = await runOccurrenceNow(schedule.id)
    const detail = await waitForRun(testApp.ctx, runId, 6_000)

    expect(detail.run.status).toBe('needs_human')
    expect(detail.run.needsHumanReason).toBe(`${failureMessage}；本轮任务未执行`)
    expect(detail.steps.every((step) => step.status === 'skipped')).toBe(true)
    expect(testApp.runtime.reloginCalls).toEqual([account.id])
    const messages = detail.logs.map((log) => log.message)
    expect(messages.filter((message) => message === '检测到登录失效，正在尝试自动重新登录…')).toHaveLength(1)
    expect(messages).toContain(failureMessage)
    expect(messages.some((message) => message.includes('自动重新登录成功'))).toBe(false)
    expect(testApp.ctx.accounts.getDto(account.id).sessionState).toBe('needs_human')
  })

  it('不具备自动重新登录条件时计划仍跳过：未保存密码、未连接或自动登录关闭', async () => {
    testApp = await createTestApp({ fakeDelayMs: 5 })
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)

    // 有保存密码，但未连接/主动断开：不自动登录
    const unlinked = await createAccount(client, {
      name: 'Unlinked',
      email: 'relogin-unlinked@example.com',
      password: 'saved-password',
    })
    testApp.runtime.enableAutoRelogin()
    const unlinkedSchedule = await createReloginSchedule(client, unlinked.id)
    expect(unlinkedSchedule.accountNextRuns).toEqual([])
    expect(testApp.ctx.schedules.scheduleOccurrence(unlinkedSchedule.id, new Date())).toEqual({ queued: 0, skipped: 1 })

    // 待人工处理但未保存密码：即使开启自动重新登录开关也不能恢复
    const noPassword = await createAccount(client, { name: 'NoPassword', email: 'relogin-nopassword@example.com' })
    await connectAccount(client, noPassword.id)
    testApp.ctx.accounts.setSessionState(noPassword.id, 'needs_human', '需要人工处理', { checkedNow: true })
    const noPasswordSchedule = await createReloginSchedule(client, noPassword.id)
    expect(noPasswordSchedule.accountNextRuns).toEqual([])
    expect(testApp.ctx.schedules.scheduleOccurrence(noPasswordSchedule.id, new Date())).toEqual({ queued: 0, skipped: 1 })

    // 有待人工处理与保存密码，但自动登录开关关闭：不纳入计划、不自动重试
    const disabledAuto = await createAccount(client, {
      name: 'DisabledAuto',
      email: 'relogin-disabled-auto@example.com',
      password: 'saved-password',
    })
    await connectAccount(client, disabledAuto.id)
    testApp.ctx.accounts.setSessionState(disabledAuto.id, 'needs_human', '需要人工处理', { checkedNow: true })
    testApp.runtime.enableAutoRelogin(false)
    const disabledAutoSchedule = await createReloginSchedule(client, disabledAuto.id)
    expect(disabledAutoSchedule.accountNextRuns).toEqual([])
    expect(testApp.ctx.schedules.scheduleOccurrence(disabledAutoSchedule.id, new Date())).toEqual({ queued: 0, skipped: 1 })
  })

  it('手动运行与重试不会触发自动重新登录（仅计划触发开启该行为）', async () => {
    testApp = await createTestApp({ fakeDelayMs: 5 })
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, {
      name: 'Alice',
      email: 'relogin-manual@example.com',
      password: 'saved-password',
    })
    await connectAccount(client, account.id)
    testApp.runtime.enableAutoRelogin()
    testApp.runtime.expireLoginOnce(account.id, 1)

    const started = await client.post('/api/runs', { accountId: account.id, taskIds: ['session.check'] })
    expect(started.statusCode).toBe(201)
    const detail = await waitForRun(testApp.ctx, started.json<{ id: string }>().id, 6_000)
    expect(detail.run.trigger).toBe('manual')
    expect(detail.run.status).toBe('needs_human')
    expect(detail.steps[0]?.status).toBe('needs_human')
    expect(testApp.runtime.reloginCalls).toEqual([])
    expect(detail.logs.some((log) => log.message.includes('自动重新登录'))).toBe(false)

    const retried = await client.post(`/api/runs/${detail.run.id}/retry`)
    expect(retried.statusCode).toBe(201)
    const retryDetail = await waitForRun(testApp.ctx, retried.json<{ id: string }>().id, 6_000)
    expect(retryDetail.run.trigger).toBe('retry')
    expect(retryDetail.run.status).toBe('needs_human')
    expect(testApp.runtime.reloginCalls).toEqual([])
  })
})
