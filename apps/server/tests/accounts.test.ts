import { afterEach, describe, expect, it } from 'vitest'
import type { AccountDto, AccountTaskSetting, TaskCatalogItem } from '@rewards-console/contracts'
import { ensureAccountTaskDefaults } from '../src/services/task-settings'
import { clientFor, createAccount, createTestApp, setupAdmin, type TestApp } from './helpers'

let testApp: TestApp | undefined

afterEach(async () => {
  if (testApp) {
    await testApp.close()
    testApp = undefined
  }
})

describe('账号、密钥与任务配置', () => {
  it('创建、列出、更新并删除账号，全程不返回密钥', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)

    const created = await client.post('/api/accounts', {
      name: '主账号',
      email: 'owner@example.com',
      locale: 'zh-CN',
      timezone: 'Asia/Shanghai',
      password: 'super-secret-pw',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      notes: '个人账号',
    })
    expect(created.statusCode).toBe(201)
    const account = created.json<AccountDto>()
    expect(account).toMatchObject({
      name: '主账号',
      email: 'owner@example.com',
      enabled: true,
      sessionState: 'unlinked',
      points: 0,
      hasPassword: true,
      hasTotp: true,
      enabledTaskCount: 5,
    })
    expect(created.body).not.toContain('super-secret-pw')
    expect(created.body).not.toContain('JBSWY3DPEHPK3PXP')
    expect(created.body).not.toContain('password_enc')

    const rawRow = testApp.ctx.db.prepare('SELECT password_enc, totp_secret_enc FROM accounts WHERE id = ?').get(account.id) as {
      password_enc: string
      totp_secret_enc: string
    }
    expect(rawRow.password_enc.startsWith('v1:')).toBe(true)
    expect(rawRow.password_enc).not.toContain('super-secret-pw')
    expect(rawRow.totp_secret_enc).not.toContain('JBSWY3DPEHPK3PXP')
    expect(testApp.ctx.accounts.getSecrets(account.id)).toEqual({
      password: 'super-secret-pw',
      totpSecret: 'JBSWY3DPEHPK3PXP',
    })

    const duplicate = await client.post('/api/accounts', { name: '复制', email: 'OWNER@example.com' })
    expect(duplicate.statusCode).toBe(409)
    expect(duplicate.json().error.code).toBe('ACCOUNT_EMAIL_EXISTS')

    const badTimezone = await client.post('/api/accounts', {
      name: '时区错误',
      email: 'timezone@example.com',
      timezone: 'Mars/Olympus',
    })
    expect(badTimezone.statusCode).toBe(400)
    expect(badTimezone.json().error.code).toBe('INVALID_TIMEZONE')

    const list = await client.get('/api/accounts')
    expect(list.statusCode).toBe(200)
    expect(list.json<AccountDto[]>()).toHaveLength(1)
    expect(list.body).not.toContain('super-secret-pw')

    const detail = await client.get(`/api/accounts/${account.id}`)
    expect(detail.statusCode).toBe(200)
    const detailBody = detail.json<{ account: AccountDto; tasks: AccountTaskSetting[]; recentRuns: unknown[] }>()
    expect(detailBody.tasks).toHaveLength(5)
    expect(detailBody.tasks[0]).toMatchObject({ taskId: 'session.check', enabled: true, config: {} })
    expect(detailBody.recentRuns).toEqual([])
    expect(detail.body).not.toContain('super-secret-pw')

    const updated = await client.patch(`/api/accounts/${account.id}`, {
      name: '改名后的账号',
      notes: 'updated notes',
      enabled: false,
    })
    expect(updated.statusCode).toBe(200)
    expect(updated.json<AccountDto>()).toMatchObject({
      name: '改名后的账号',
      notes: 'updated notes',
      enabled: false,
      hasPassword: true,
      hasTotp: true,
    })
    expect(testApp.ctx.accounts.getSecrets(account.id).password).toBe('super-secret-pw')

    const passwordUpdated = await client.patch(`/api/accounts/${account.id}`, { password: 'another-secret-pw' })
    expect(passwordUpdated.statusCode).toBe(200)
    expect(testApp.ctx.accounts.getSecrets(account.id).password).toBe('another-secret-pw')

    const invalidUpdate = await client.patch(`/api/accounts/${account.id}`, { timezone: 'Nope/Nope' })
    expect(invalidUpdate.statusCode).toBe(400)
    expect(invalidUpdate.json().error.code).toBe('INVALID_TIMEZONE')

    const deleted = await client.del(`/api/accounts/${account.id}`)
    expect(deleted.statusCode).toBe(200)
    const missing = await client.get(`/api/accounts/${account.id}`)
    expect(missing.statusCode).toBe(404)
  })

  it('校验并持久化每个账号的任务开关与配置', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, { email: 'tasks@example.com' })

    const catalogResponse = await client.get('/api/tasks')
    expect(catalogResponse.statusCode).toBe(200)
    const catalog = catalogResponse.json<{ tasks: TaskCatalogItem[] }>().tasks
    expect(catalog.map((task) => task.id)).toEqual([
      'session.check',
      'rewards.daily',
      'rewards.search',
      'rewards.activities',
      'rewards.dailyTasks',
    ])
    expect(catalog.find((task) => task.id === 'rewards.search')?.accountSettings[0]).toMatchObject({
      accountId: account.id,
      enabled: true,
      config: { desktopCount: 1 },
    })
    expect(catalog.every((task) => ['full', 'partial', 'unsupported'].includes(task.liveSupport))).toBe(true)

    const updated = await client.put(`/api/accounts/${account.id}/tasks/rewards.search`, {
      enabled: false,
      config: { desktopCount: 5 },
    })
    expect(updated.statusCode).toBe(200)
    const setting = updated.json<AccountTaskSetting>()
    expect(setting).toMatchObject({
      accountId: account.id,
      taskId: 'rewards.search',
      enabled: false,
      config: { desktopCount: 5 },
    })

    const outOfRange = await client.put(`/api/accounts/${account.id}/tasks/rewards.search`, {
      config: { desktopCount: 500 },
    })
    expect(outOfRange.statusCode).toBe(400)
    expect(outOfRange.json().error.code).toBe('INVALID_TASK_CONFIG')

    const unknownField = await client.put(`/api/accounts/${account.id}/tasks/rewards.search`, {
      config: { notARealField: true },
    })
    expect(unknownField.statusCode).toBe(400)

    const unknownTask = await client.put(`/api/accounts/${account.id}/tasks/not.a.task`, { enabled: true })
    expect(unknownTask.statusCode).toBe(400)
    expect(unknownTask.json().error.code).toBe('UNKNOWN_TASK')

    const after = await client.get(`/api/accounts/${account.id}`)
    const body = after.json<{ account: AccountDto; tasks: AccountTaskSetting[] }>()
    expect(body.account.enabledTaskCount).toBe(4)
    expect(body.tasks.find((task) => task.taskId === 'rewards.search')).toMatchObject({
      enabled: false,
      config: { desktopCount: 5 },
    })
  })

  it('显式连接与断开演示会话', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, { email: 'connect@example.com' })

    const connected = await client.post(`/api/accounts/${account.id}/connect`)
    expect(connected.statusCode).toBe(200)
    expect(connected.json<{ account: AccountDto }>().account.sessionState).toBe('connected')
    expect(connected.body).toContain('不会访问 Microsoft')

    const disconnected = await client.post(`/api/accounts/${account.id}/disconnect`)
    expect(disconnected.statusCode).toBe(200)
    expect(disconnected.json<{ account: AccountDto }>().account.sessionState).toBe('unlinked')
  })

  it('为已有账号补齐任务目录新增的任务默认设置', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const account = await createAccount(client, { email: 'backfill@example.com' })

    testApp.ctx.db
      .prepare("DELETE FROM account_tasks WHERE account_id = ? AND task_id = 'rewards.dailyTasks'")
      .run(account.id)
    const before = (await client.get('/api/accounts')).json<AccountDto[]>()[0]
    expect(before?.enabledTaskCount).toBe(4)

    ensureAccountTaskDefaults(testApp.ctx.db)
    const detail = await client.get(`/api/accounts/${account.id}`)
    const body = detail.json<{ account: AccountDto; tasks: AccountTaskSetting[] }>()
    expect(body.account.enabledTaskCount).toBe(5)
    expect(body.tasks.find((task) => task.taskId === 'rewards.dailyTasks')).toMatchObject({
      enabled: true,
      config: {},
    })
  })
})
