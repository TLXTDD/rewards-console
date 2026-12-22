import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import type { NotificationChannelDto, RunDetailDto } from '@rewards-console/contracts'
import { clientFor, createTestApp, setupAdmin, type TestApp } from './helpers'

let testApp: TestApp | undefined
let server: Server | undefined

afterEach(async () => {
  if (server) {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server!.close(() => resolve()))
    server = undefined
  }
  if (testApp) {
    await testApp.close()
    testApp = undefined
  }
})

async function startCaptureServer(): Promise<{ baseUrl: string; messages: { url: string; body: string }[] }> {
  const messages: { url: string; body: string }[] = []
  server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => {
      body += chunk
    })
    request.on('end', () => {
      messages.push({ url: request.url ?? '', body })
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end('{"ok":true}')
    })
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()))
  const port = (server.address() as AddressInfo).port
  return { baseUrl: `http://127.0.0.1:${port}`, messages }
}

function sampleRunDetail(status: RunDetailDto['run']['status']): RunDetailDto {
  const now = new Date().toISOString()
  return {
    run: {
      id: 'run_sample',
      accountId: 'acc_sample',
      accountName: '测试账号',
      trigger: 'manual',
      status,
      scheduleId: null,
      taskIds: ['rewards.search'],
      taskNames: ['搜索积分'],
      createdAt: now,
      startedAt: now,
      finishedAt: now,
      error: status === 'failed' ? '搜索页加载超时' : null,
      summary: status === 'failed' ? '本轮失败：搜索页加载超时' : '完成 1 项任务',
      needsHumanReason: null,
    },
    steps: [],
    logs: [],
  }
}

describe('通知渠道', () => {
  it('创建 Webhook 时不泄露配置，可发送测试并按事件过滤', async () => {
    const capture = await startCaptureServer()
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)

    const missingConfig = await client.post('/api/notifications', {
      name: '未配置',
      type: 'webhook',
      events: ['run.failed'],
    })
    expect(missingConfig.statusCode).toBe(400)
    expect(missingConfig.json().error.code).toBe('VALIDATION_ERROR')

    const created = await client.post('/api/notifications', {
      name: '本地 Webhook',
      type: 'webhook',
      events: ['run.failed'],
      config: { url: `${capture.baseUrl}/hook` },
    })
    expect(created.statusCode).toBe(201)
    const channel = created.json<NotificationChannelDto>()
    expect(channel).toMatchObject({
      name: '本地 Webhook',
      type: 'webhook',
      enabled: true,
      events: ['run.failed'],
      configuredFields: ['url'],
    })
    expect(created.body).not.toContain(capture.baseUrl)
    expect(created.body).not.toContain('config_enc')

    const listed = await client.get('/api/notifications')
    expect(listed.statusCode).toBe(200)
    expect(listed.body).not.toContain(capture.baseUrl)
    expect(listed.json<NotificationChannelDto[]>()[0]?.configuredFields).toEqual(['url'])

    const testResponse = await client.post(`/api/notifications/${channel.id}/test`)
    expect(testResponse.statusCode).toBe(200)
    expect(testResponse.json()).toMatchObject({ ok: true })
    expect(capture.messages).toHaveLength(1)
    expect(capture.messages[0]?.url).toBe('/hook')
    expect(JSON.parse(capture.messages[0]!.body)).toMatchObject({ event: 'test' })

    await testApp.ctx.notifications.notifyRunFinished(sampleRunDetail('succeeded'))
    expect(capture.messages).toHaveLength(1) // 未订阅该事件，不应收到通知

    await testApp.ctx.notifications.notifyRunFinished(sampleRunDetail('failed'))
    expect(capture.messages).toHaveLength(2)
    const failedBody = JSON.parse(capture.messages[1]!.body) as { event: string; title: string; text: string }
    expect(failedBody.event).toBe('run.failed')
    expect(failedBody.title).toContain('测试账号')
    expect(failedBody.text).toContain('搜索页加载超时')

    const changedUrl = `${capture.baseUrl}/hook-v2`
    const patched = await client.patch(`/api/notifications/${channel.id}`, {
      name: '改名的 Webhook',
      config: { url: changedUrl },
    })
    expect(patched.statusCode).toBe(200)
    expect(patched.body).not.toContain(changedUrl)
    await client.post(`/api/notifications/${channel.id}/test`)
    expect(capture.messages[capture.messages.length - 1]?.url).toBe('/hook-v2')

    const disabled = await client.patch(`/api/notifications/${channel.id}`, { enabled: false })
    expect(disabled.statusCode).toBe(200)
    expect(disabled.json<NotificationChannelDto>().enabled).toBe(false)

    const deleted = await client.del(`/api/notifications/${channel.id}`)
    expect(deleted.statusCode).toBe(200)
    expect((await client.get('/api/notifications')).json<NotificationChannelDto[]>()).toEqual([])
  })

  it('校验各渠道专属字段，并只报告已配置字段名而不返回值', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)

    const cases: { type: string; config: Record<string, string>; fields: string[] }[] = [
      { type: 'serverchan', config: { sendKey: 'SCT-demo-key' }, fields: ['sendKey'] },
      { type: 'pushplus', config: { token: 'pushplus-demo-token' }, fields: ['token'] },
      { type: 'telegram', config: { botToken: 'bot-demo-token', chatId: '12345' }, fields: ['botToken', 'chatId'] },
    ]
    for (const testCase of cases) {
      const missing = await client.post('/api/notifications', { name: '缺少字段', type: testCase.type, config: {} })
      expect(missing.statusCode).toBe(400)
      const created = await client.post('/api/notifications', {
        name: `渠道 ${testCase.type}`,
        type: testCase.type,
        config: testCase.config,
      })
      expect(created.statusCode).toBe(201)
      const dto = created.json<NotificationChannelDto>()
      expect(dto.configuredFields).toEqual(testCase.fields)
      for (const value of Object.values(testCase.config)) {
        expect(created.body).not.toContain(value)
      }
    }
    const invalidUrl = await client.post('/api/notifications', {
      name: '坏 Webhook',
      type: 'webhook',
      config: { url: 'not-a-url' },
    })
    expect(invalidUrl.statusCode).toBe(400)
    expect(invalidUrl.json().error.code).toBe('VALIDATION_ERROR')

    const all = (await client.get('/api/notifications')).json<NotificationChannelDto[]>()
    expect(all).toHaveLength(3)
  })
})
