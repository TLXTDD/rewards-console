import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunDetailDto, RunDto, SettingsDto, TaskCatalogItem } from '@rewards-console/contracts'
import { getServerLanguage, setServerLanguage } from '../src/i18n'
import { listTaskMeta } from '../src/tasks/catalog'
import {
  clientFor,
  connectAccount,
  createAccount,
  createTestApp,
  setupAdmin,
  waitFor,
  waitForRun,
  type TestApp,
  type TestClient,
} from './helpers'

let testApp: TestApp | undefined

afterEach(async () => {
  vi.unstubAllGlobals()
  if (testApp) {
    await testApp.close()
    testApp = undefined
  }
  // 服务端语言是进程级状态：测试结束必须恢复默认中文，避免影响其它测试文件。
  setServerLanguage('zh-CN')
})

async function patchLanguage(client: TestClient, language: 'zh-CN' | 'en-US'): Promise<void> {
  const response = await client.patch('/api/settings', { language })
  expect(response.statusCode).toBe(200)
  expect(response.json<SettingsDto>().language).toBe(language)
  expect(getServerLanguage()).toBe(language)
}

interface CapturedNotification {
  url: string
  body: { event: string; title: string; text: string }
}

function stubNotificationFetch(): CapturedNotification[] {
  const calls: CapturedNotification[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown, init?: RequestInit) => {
      calls.push({
        url: String(input),
        body: JSON.parse(String(init?.body ?? '{}')) as CapturedNotification['body'],
      })
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    }),
  )
  return calls
}

function sampleRunDetail(overrides: Partial<RunDetailDto['run']> = {}): RunDetailDto {
  const now = new Date().toISOString()
  return {
    run: {
      id: 'run_sample',
      accountId: 'acc_sample',
      accountName: '张三',
      trigger: 'manual',
      status: 'succeeded',
      scheduleId: null,
      batchId: null,
      taskIds: ['rewards.search'],
      taskNames: ['Bing search check-in'],
      createdAt: now,
      startedAt: now,
      finishedAt: now,
      error: null,
      summary: '完成 1 项任务，+3 积分',
      needsHumanReason: null,
      ...overrides,
    },
    steps: [],
    logs: [],
  }
}

describe('服务端国际化：设置、任务目录与运行', () => {
  it('PATCH /api/settings 持久化语言，GET 返回并可在中英文间切换', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)

    const initial = await client.get('/api/settings')
    expect(initial.statusCode).toBe(200)
    expect(initial.json<SettingsDto>().language).toBe('zh-CN')

    const toEnglish = await client.patch('/api/settings', { language: 'en-US' })
    expect(toEnglish.statusCode).toBe(200)
    expect(toEnglish.json<SettingsDto>().language).toBe('en-US')
    expect(testApp.ctx.settings.get().language).toBe('en-US')
    expect(getServerLanguage()).toBe('en-US')
    expect((await client.get('/api/settings')).json<SettingsDto>().language).toBe('en-US')
    const storedEnglish = testApp.ctx.db
      .prepare("SELECT value FROM app_settings WHERE key = 'language'")
      .get() as { value: string }
    expect(storedEnglish.value).toBe('en-US')

    // 模拟服务重启：新建 SettingsService 时从 app_settings 恢复语言。
    setServerLanguage('zh-CN')
    const { SettingsService } = await import('../src/services/settings')
    new SettingsService(testApp.ctx.db)
    expect(getServerLanguage()).toBe('en-US')

    const toChinese = await client.patch('/api/settings', { language: 'zh-CN' })
    expect(toChinese.statusCode).toBe(200)
    expect(toChinese.json<SettingsDto>().language).toBe('zh-CN')
    expect(getServerLanguage()).toBe('zh-CN')
    expect((await client.get('/api/settings')).json<SettingsDto>().language).toBe('zh-CN')
    const storedChinese = testApp.ctx.db
      .prepare("SELECT value FROM app_settings WHERE key = 'language'")
      .get() as { value: string }
    expect(storedChinese.value).toBe('zh-CN')
  })

  it('任务目录按当前语言返回文案与校验错误，且不修改中文基准数据', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)

    const zhCatalog = (await client.get('/api/tasks')).json<{ tasks: TaskCatalogItem[] }>().tasks
    const zhSearch = zhCatalog.find((task) => task.id === 'rewards.search')!
    expect(zhSearch.name).toBe('必应搜索打卡')
    expect(zhSearch.short).toBe('每天 1 次搜索完成打卡')
    expect(zhSearch.description).toContain('必应搜索连续打卡')
    expect(zhSearch.category).toBe('搜索')
    expect(zhSearch.estimate).toBe('约 30 秒')
    expect(zhSearch.liveNote).toContain('桌面端搜索')
    expect(zhSearch.configFields[0]).toMatchObject({
      key: 'desktopCount',
      label: '每日搜索次数（桌面端）',
      suffix: '次',
      type: 'number',
      defaultValue: 1,
      min: 0,
      max: 50,
    })
    expect(zhSearch.defaultConfig).toEqual({ desktopCount: 1 })
    const baseBefore = listTaskMeta()

    await patchLanguage(client, 'en-US')
    const enCatalog = (await client.get('/api/tasks')).json<{ tasks: TaskCatalogItem[] }>().tasks
    expect(enCatalog.map((task) => task.id)).toEqual(zhCatalog.map((task) => task.id))
    const enSearch = enCatalog.find((task) => task.id === 'rewards.search')!
    expect(enSearch).toMatchObject({
      id: 'rewards.search',
      name: 'Bing search check-in',
      short: 'Complete the daily check-in with one search',
      category: 'Search',
      estimate: 'About 30 seconds',
      accent: 'blue',
      liveSupport: 'partial',
      defaultConfig: { desktopCount: 1 },
      defaultEnabled: true,
    })
    expect(enSearch.description).toContain('one Bing search per day')
    expect(enSearch.liveNote).toContain('Search 1/1')
    expect(enSearch.configFields[0]).toMatchObject({
      key: 'desktopCount',
      type: 'number',
      defaultValue: 1,
      min: 0,
      max: 50,
      label: 'Daily searches (desktop)',
      suffix: 'searches',
    })
    expect(enSearch.configFields[0]?.help).toContain('default is 1')
    expect(enCatalog.find((task) => task.id === 'session.check')).toMatchObject({
      name: 'Session check',
      category: 'Security',
      liveSupport: 'full',
    })
    expect(enCatalog.find((task) => task.id === 'rewards.daily')).toMatchObject({
      name: 'Daily activities',
      category: 'Rewards',
    })
    expect(enCatalog.find((task) => task.id === 'rewards.activities')?.name).toBe('Activities & streaks')
    expect(enCatalog.find((task) => task.id === 'rewards.dailyTasks')?.name).toBe('Daily tasks')

    // 英文读取只返回本地化副本，中文基准数组和之后切回中文的结果都保持不变。
    expect(listTaskMeta().find((task) => task.id === 'rewards.daily')?.name).toBe('Daily activities')
    expect(baseBefore.find((task) => task.id === 'rewards.search')?.name).toBe('必应搜索打卡')

    const account = await createAccount(client, { email: 'catalog-i18n@example.com' })
    const badValue = await client.put(`/api/accounts/${account.id}/tasks/rewards.search`, {
      config: { desktopCount: 500 },
    })
    expect(badValue.statusCode).toBe(400)
    expect(badValue.json().error).toEqual({
      code: 'INVALID_TASK_CONFIG',
      message: '"Daily searches (desktop)" must be at most 50',
    })
    const badType = await client.put(`/api/accounts/${account.id}/tasks/rewards.search`, {
      config: { desktopCount: 'many' },
    })
    expect(badType.json().error).toMatchObject({
      code: 'INVALID_TASK_CONFIG',
      message: '"Daily searches (desktop)" must be an integer',
    })
    const badField = await client.put(`/api/accounts/${account.id}/tasks/rewards.search`, {
      config: { nope: 1 },
    })
    expect(badField.json().error).toEqual({
      code: 'INVALID_TASK_CONFIG',
      message: 'Unknown config option: nope',
    })
    const unknownTask = await client.put(`/api/accounts/${account.id}/tasks/not.a.task`, { enabled: true })
    expect(unknownTask.statusCode).toBe(400)
    expect(unknownTask.json().error).toEqual({ code: 'UNKNOWN_TASK', message: 'Unknown task: not.a.task' })

    await patchLanguage(client, 'zh-CN')
    const zhAgain = listTaskMeta()
    expect(zhAgain).toEqual(baseBefore)
    expect(zhAgain.find((task) => task.id === 'rewards.search')?.name).toBe('必应搜索打卡')
    const badZh = await client.put(`/api/accounts/${account.id}/tasks/rewards.search`, {
      config: { desktopCount: 500 },
    })
    expect(badZh.json().error).toEqual({
      code: 'INVALID_TASK_CONFIG',
      message: '「每日搜索次数（桌面端）」不能大于 50',
    })
  })

  it('英文模式下运行摘要、步骤日志与跳过/失败/待人工文案为英文，中文模式保持原样', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, { email: 'i18n-run@example.com' })
    await connectAccount(client, account.id)

    await patchLanguage(client, 'en-US')
    const started = await client.post('/api/runs', { accountId: account.id })
    expect(started.statusCode).toBe(201)
    const startedRun = started.json<RunDto>()
    expect(startedRun.taskNames).toEqual([
      'Session check',
      'Daily activities',
      'Bing search check-in',
      'Activities & streaks',
      'Daily tasks',
    ])

    const first = await waitForRun(testApp.ctx, startedRun.id)
    expect(first.run.status).toBe('succeeded')
    expect(first.run.summary).toBe('Completed 5 tasks, +103 points')
    expect(first.steps[0]?.taskName).toBe('Session check')
    expect(first.logs.some((log) => log.message.includes('Started · Session check'))).toBe(true)
    expect(first.logs.some((log) => log.message.includes('Started · Daily activities'))).toBe(true)
    expect(
      first.logs.some((log) => log.message.includes('Run finished · Succeeded · Completed 5 tasks, +103 points')),
    ).toBe(true)

    // 第二次运行：RunManager 生成的跳过摘要和步骤消息应为英文。
    const secondStart = await client.post('/api/runs', { accountId: account.id })
    expect(secondStart.statusCode).toBe(201)
    const second = await waitForRun(testApp.ctx, secondStart.json<RunDto>().id)
    expect(second.run.status).toBe('succeeded')
    expect(second.run.summary).toBe("Today's tasks are already complete, skipped 5")
    expect(second.steps.every((step) => step.message === 'Already completed today; skipping duplicate run')).toBe(true)
    expect(
      second.logs.some((log) => log.message.includes('↷ Session check already completed today; skipping duplicate run')),
    ).toBe(true)
    expect(second.logs.some((log) => log.message.includes('Run finished · Succeeded ·'))).toBe(true)

    // 未连接账号：RunManager 生成的待人工原因、会话提示和前置检查消息也使用英文。
    const unlinked = await createAccount(client, { email: 'i18n-unlinked@example.com' })
    const humanStart = await client.post('/api/runs', { accountId: unlinked.id })
    expect(humanStart.statusCode).toBe(201)
    const human = await waitForRun(testApp.ctx, humanStart.json<RunDto>().id)
    expect(human.run.status).toBe('needs_human')
    expect(human.run.summary).toBe('Waiting for manual attention')
    expect(human.run.needsHumanReason).toBe(
      'Account is not connected; sign in or connect on the Accounts page first; tasks were not run this round',
    )
    expect(human.run.error).toBe(human.run.needsHumanReason)
    expect(human.steps.every((step) => step.status === 'skipped')).toBe(true)
    expect(human.steps.every((step) => step.message === 'Pre-check failed; task was not executed')).toBe(true)
    expect(human.logs.some((log) => log.message.includes('Account is not connected'))).toBe(true)
    expect(testApp.ctx.accounts.getDto(unlinked.id).sessionMessage).toBe(
      'Account is not connected; sign in or connect on the Accounts page first',
    )

    // 运行开始前账号被停用：失败摘要与错误均为英文。
    const disabled = await createAccount(client, { name: '停用账号', email: 'i18n-disabled@example.com' })
    await connectAccount(client, disabled.id)
    const queued = testApp.ctx.runs.enqueue({ accountId: disabled.id, taskIds: ['session.check'] })
    testApp.ctx.accounts.update(disabled.id, { enabled: false })
    const failed = await waitForRun(testApp.ctx, queued.id)
    expect(failed.run.status).toBe('failed')
    expect(failed.run.summary).toBe('Account disabled')
    expect(failed.run.error).toBe('Account is disabled; tasks were not run this round')
    expect(failed.steps[0]?.message).toBe('Pre-check failed; task was not executed')
    expect(failed.logs.some((log) => log.message === 'Account is disabled; tasks were not run this round')).toBe(true)

    // 切回中文后，同样的运行流程保持原有中文摘要与日志。
    await patchLanguage(client, 'zh-CN')
    const zhAccount = await createAccount(client, { email: 'i18n-zh-run@example.com' })
    await connectAccount(client, zhAccount.id)
    const zhStart = await client.post('/api/runs', { accountId: zhAccount.id })
    expect(zhStart.statusCode).toBe(201)
    const zhRun = await waitForRun(testApp.ctx, zhStart.json<RunDto>().id)
    expect(zhRun.run.status).toBe('succeeded')
    expect(zhRun.run.taskNames[0]).toBe('会话体检')
    expect(zhRun.run.summary).toBe('完成 5 项任务，+103 积分')
    expect(zhRun.logs.some((log) => log.message.includes('开始 · 会话体检'))).toBe(true)
    expect(
      zhRun.logs.some((log) => log.message.includes('本轮运行结束 · 已完成 · 完成 5 项任务，+103 积分')),
    ).toBe(true)
  })

  it('英文模式下应用级与认证错误信息为英文', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    await patchLanguage(client, 'en-US')

    const badOrigin = await testApp.app.inject({
      method: 'POST',
      url: '/api/accounts',
      headers: { cookie, origin: 'https://evil.example' },
      payload: { name: 'X', email: 'x@example.com' },
    })
    expect(badOrigin.statusCode).toBe(403)
    expect(badOrigin.json().error).toEqual({
      code: 'BAD_ORIGIN',
      message: 'Request origin does not match this site',
    })

    const badLogin = await testApp.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'definitely wrong' },
    })
    expect(badLogin.statusCode).toBe(401)
    expect(badLogin.json().error).toEqual({
      code: 'INVALID_CREDENTIALS',
      message: 'Incorrect username or password',
    })

    const logout = await client.post('/api/auth/logout')
    expect(logout.statusCode).toBe(200)
    const unauthorized = await client.get('/api/accounts')
    expect(unauthorized.statusCode).toBe(401)
    expect(unauthorized.json().error).toEqual({ code: 'UNAUTHORIZED', message: 'Please sign in first' })

    const missing = await client.post('/api/accounts', { email: 'missing-name@example.com' })
    expect(missing.statusCode).toBe(401)
  })
})

describe('服务端国际化：通知与调度', () => {
  it('英文模式下通知标题与正文为英文，中文模式保持原有文案', async () => {
    const calls = stubNotificationFetch()
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const created = await client.post('/api/notifications', {
      name: 'Deploy webhook',
      type: 'webhook',
      events: ['run.succeeded', 'run.partial', 'run.failed', 'run.needs_human'],
      config: { url: 'https://hooks.example.test/i18n' },
    })
    expect(created.statusCode).toBe(201)
    const channelId = created.json<{ id: string }>().id

    // 中文基线：单账号运行通知与测试通知保持原有文案。
    await testApp.ctx.notifications.notifyRunFinished(sampleRunDetail())
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://hooks.example.test/i18n')
    expect(calls[0]!.body).toMatchObject({
      event: 'run.succeeded',
      title: 'Rewards Console · 运行成功 · 张三',
    })
    expect(calls[0]!.body.text).toBe(
      ['账号：张三', '状态：运行成功', '摘要：完成 1 项任务，+3 积分', '运行：run_sample'].join('\n'),
    )

    const zhTest = await client.post(`/api/notifications/${channelId}/test`)
    expect(zhTest.statusCode).toBe(200)
    expect(zhTest.json()).toEqual({ ok: true, message: '测试通知已发送' })
    expect(calls).toHaveLength(2)
    expect(calls[1]!.body).toMatchObject({ event: 'test', title: 'Rewards Console 测试通知' })
    expect(calls[1]!.body.text).toBe('这是一条测试通知。渠道「Deploy webhook」配置可以正常发送消息。')

    await patchLanguage(client, 'en-US')
    const missingConfig = await client.post('/api/notifications', {
      name: 'Missing config',
      type: 'webhook',
      events: ['run.failed'],
    })
    expect(missingConfig.statusCode).toBe(400)
    expect(missingConfig.json().error).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Missing notification channel config field: url',
    })

    await testApp.ctx.notifications.notifyRunFinished(
      sampleRunDetail({ accountName: 'Alice', summary: 'Completed 1 task, +3 points' }),
    )
    expect(calls).toHaveLength(3)
    expect(calls[2]!.body).toMatchObject({
      event: 'run.succeeded',
      title: 'Rewards Console · Succeeded · Alice',
    })
    expect(calls[2]!.body.text).toBe(
      [
        'Account: Alice',
        'Status: Succeeded',
        'Summary: Completed 1 task, +3 points',
        'Run: run_sample',
      ].join('\n'),
    )

    await testApp.ctx.notifications.notifyRunFinished(
      sampleRunDetail({
        accountName: 'Alice',
        status: 'failed',
        summary: '1 failed',
        error: 'Task execution error: timeout',
      }),
    )
    expect(calls).toHaveLength(4)
    expect(calls[3]!.body).toMatchObject({ event: 'run.failed', title: 'Rewards Console · Failed · Alice' })
    expect(calls[3]!.body.text).toContain('Status: Failed')
    expect(calls[3]!.body.text).toContain('Reason: Task execution error: timeout')

    const enTest = await client.post(`/api/notifications/${channelId}/test`)
    expect(enTest.statusCode).toBe(200)
    expect(enTest.json()).toEqual({ ok: true, message: 'Test notification sent' })
    expect(calls).toHaveLength(5)
    expect(calls[4]!.body).toMatchObject({ event: 'test', title: 'Rewards Console test notification' })
    expect(calls[4]!.body.text).toBe(
      'This is a test notification. The "Deploy webhook" channel is configured correctly and can send messages.',
    )
  })

  it('英文模式下多账号立即运行合并通知的标题与正文为英文', async () => {
    const calls = stubNotificationFetch()
    testApp = await createTestApp({ fakeDelayMs: 10 })
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const first = await createAccount(client, { name: 'Alice', email: 'i18n-batch-a@example.com' })
    const second = await createAccount(client, { name: 'Bob', email: 'i18n-batch-b@example.com' })
    await connectAccount(client, first.id)
    await connectAccount(client, second.id)
    const created = await client.post('/api/notifications', {
      name: 'Batch hook',
      type: 'webhook',
      events: ['run.succeeded', 'run.partial', 'run.failed', 'run.needs_human'],
      config: { url: 'https://hooks.example.test/batch' },
    })
    expect(created.statusCode).toBe(201)

    await patchLanguage(client, 'en-US')
    const started = await client.post('/api/runs/batch', { accountIds: [first.id, second.id] })
    expect(started.statusCode).toBe(201)
    const batch = started.json<{ batchId: string | null; runs: RunDto[] }>()
    expect(batch.batchId).toBeTruthy()
    expect(batch.runs).toHaveLength(2)
    for (const run of batch.runs) {
      const detail = await waitForRun(testApp.ctx, run.id)
      expect(detail.run.status).toBe('succeeded')
      expect(detail.run.summary).toBe('Completed 5 tasks, +103 points')
      expect(detail.run.taskNames[0]).toBe('Session check')
    }

    await waitFor(() => calls.length >= 1, 4_000, 20)
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(calls).toHaveLength(1)
    const body = calls[0]!.body
    expect(body.event).toBe('run.succeeded')
    expect(body.title).toBe('Rewards Console · Succeeded · 2 accounts')
    expect(body.text).toContain('Batch: Run now')
    expect(body.text).toContain('Summary: 2 accounts · succeeded 2')
    expect(body.text).toContain('Alice (Succeeded): Completed 5 tasks, +103 points')
    expect(body.text).toContain('Bob (Succeeded): Completed 5 tasks, +103 points')
  })

  it('英文模式下计划校验错误与待触发账号的跳过/取消原因为英文', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, { name: 'Alice', email: 'i18n-sched@example.com' })
    await connectAccount(client, account.id)
    await patchLanguage(client, 'en-US')

    const invalidCron = await client.post('/api/schedules', {
      name: 'Bad',
      cronExpr: 'not a cron',
      timezone: 'Asia/Shanghai',
    })
    expect(invalidCron.statusCode).toBe(400)
    expect(invalidCron.json().error.code).toBe('INVALID_CRON')
    expect(invalidCron.json().error.message).toMatch(/^Invalid cron expression: /)

    const invalidTimezone = await client.post('/api/schedules', {
      name: 'Bad',
      cronExpr: '0 8 * * *',
      timezone: 'Mars/Olympus',
    })
    expect(invalidTimezone.statusCode).toBe(400)
    expect(invalidTimezone.json().error).toEqual({
      code: 'INVALID_TIMEZONE',
      message: 'Enter a valid IANA time zone, e.g. Asia/Shanghai',
    })

    const unknownTask = await client.post('/api/schedules', {
      name: 'Bad',
      cronExpr: '0 8 * * *',
      timezone: 'Asia/Shanghai',
      taskIds: ['not.a.task'],
    })
    expect(unknownTask.statusCode).toBe(400)
    expect(unknownTask.json().error).toEqual({ code: 'UNKNOWN_TASK', message: 'Unknown task: not.a.task' })

    // 停用计划：尚未触发的 pending 行被取消，原因使用英文。
    const cancelledSchedule = await client.post('/api/schedules', {
      name: 'Morning run',
      cronExpr: '0 8 * * *',
      timezone: 'Asia/Shanghai',
      accountIds: [account.id],
      taskIds: ['session.check'],
      randomWindowMinutes: 1,
    })
    expect(cancelledSchedule.statusCode).toBe(201)
    const cancelledScheduleId = cancelledSchedule.json<{ id: string }>().id
    expect(
      testApp.ctx.schedules.scheduleOccurrence(cancelledScheduleId, new Date(Date.now() + 60_000)),
    ).toEqual({ queued: 1, skipped: 0 })
    const disabled = await client.patch(`/api/schedules/${cancelledScheduleId}`, { enabled: false })
    expect(disabled.statusCode).toBe(200)
    const cancelledRow = testApp.ctx.db
      .prepare('SELECT status, reason FROM scheduled_account_runs WHERE schedule_id = ?')
      .get(cancelledScheduleId) as { status: string; reason: string | null }
    expect(cancelledRow.status).toBe('cancelled')
    expect(cancelledRow.reason).toBe('Schedule was disabled; accounts not yet run were cancelled')

    // 到点扫描时发现账号未连接：写入英文跳过原因。
    const skipSchedule = await client.post('/api/schedules', {
      name: 'Skip check',
      cronExpr: '0 9 * * *',
      timezone: 'Asia/Shanghai',
      accountIds: [account.id],
      taskIds: ['session.check'],
      randomWindowMinutes: 0,
    })
    expect(skipSchedule.statusCode).toBe(201)
    const skipScheduleId = skipSchedule.json<{ id: string }>().id
    expect(
      testApp.ctx.schedules.scheduleOccurrence(skipScheduleId, new Date(Date.now() + 60_000)),
    ).toEqual({ queued: 1, skipped: 0 })
    const disconnected = await client.post(`/api/accounts/${account.id}/disconnect`)
    expect(disconnected.statusCode).toBe(200)
    testApp.ctx.db
      .prepare("UPDATE scheduled_account_runs SET run_at = ? WHERE schedule_id = ? AND status = 'pending'")
      .run(new Date(Date.now() - 1_000).toISOString(), skipScheduleId)
    testApp.ctx.schedules.processDueScheduledRuns()
    const skippedRow = testApp.ctx.db
      .prepare('SELECT status, reason FROM scheduled_account_runs WHERE schedule_id = ?')
      .get(skipScheduleId) as { status: string; reason: string | null }
    expect(skippedRow.status).toBe('skipped')
    expect(skippedRow.reason).toBe('Account is not connected; skipped')
  })

  it('英文模式下时区与共享契约校验错误为英文，切回中文后恢复', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    await patchLanguage(client, 'en-US')

    const badTimezone = await client.patch('/api/settings', { timezone: 'Not/A_Zone' })
    expect(badTimezone.statusCode).toBe(400)
    expect(badTimezone.json().error).toEqual({
      code: 'INVALID_TIMEZONE',
      message: 'Enter a valid IANA timezone, e.g. Asia/Shanghai',
    })

    // 共享契约的自定义中文消息由服务端 i18n 词典翻译，并保留字段路径。
    const blankName = await client.post('/api/accounts', { name: '   ', email: 'valid@example.com' })
    expect(blankName.statusCode).toBe(400)
    expect(blankName.json().error).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Enter an account name (name)',
    })
    const longWindow = await client.post('/api/schedules', {
      name: 'Window',
      cronExpr: '0 8 * * *',
      timezone: 'UTC',
      randomWindowMinutes: 181,
    })
    expect(longWindow.statusCode).toBe(400)
    expect(longWindow.json().error).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Random window cannot exceed 180 minutes (randomWindowMinutes)',
    })

    await patchLanguage(client, 'zh-CN')
    const zhBadTimezone = await client.patch('/api/settings', { timezone: 'Not/A_Zone' })
    expect(zhBadTimezone.json().error).toEqual({
      code: 'INVALID_TIMEZONE',
      message: '请输入合法的 IANA 时区，例如 Asia/Shanghai',
    })
    const zhBlankName = await client.post('/api/accounts', { name: '   ', email: 'valid@example.com' })
    expect(zhBlankName.json().error).toEqual({
      code: 'VALIDATION_ERROR',
      message: '请输入账号名称（name）',
    })
  })
})
