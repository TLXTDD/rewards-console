import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import nodemailer from 'nodemailer'
import type { NotificationChannelDto, RunDetailDto } from '@rewards-console/contracts'
import { clientFor, connectAccount, createAccount, createTestApp, setupAdmin, type TestApp } from './helpers'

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
      batchId: null,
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

  it('支持扩展通知渠道的配置校验与可选字段', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)

    const cases: { type: string; config: Record<string, string>; fields: string[] }[] = [
      { type: 'wecom', config: { webhookUrl: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=demo' }, fields: ['webhookUrl'] },
      {
        type: 'dingtalk',
        config: { webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=demo', secret: 'SEC-demo' },
        fields: ['webhookUrl', 'secret'],
      },
      { type: 'feishu', config: { webhookUrl: 'https://open.feishu.cn/open-apis/bot/v2/hook/demo' }, fields: ['webhookUrl'] },
      { type: 'bark', config: { key: 'bark-demo-key' }, fields: ['key'] },
      { type: 'ntfy', config: { topic: 'rewards-demo', token: 'tk_demo' }, fields: ['topic', 'token'] },
      { type: 'gotify', config: { serverUrl: 'https://gotify.example.com', appToken: 'gotify-demo-token' }, fields: ['serverUrl', 'appToken'] },
      { type: 'pushdeer', config: { pushkey: 'PD-demo-key' }, fields: ['pushkey'] },
      { type: 'discord', config: { webhookUrl: 'https://discord.com/api/webhooks/1/demo' }, fields: ['webhookUrl'] },
      { type: 'slack', config: { webhookUrl: 'https://hooks.slack.com/services/T/B/X' }, fields: ['webhookUrl'] },
      {
        type: 'email',
        config: {
          host: 'smtp.example.com',
          port: '465',
          user: 'mailer@example.com',
          pass: 'smtp-demo-pass',
          from: 'mailer@example.com',
          to: 'to@example.com',
        },
        fields: ['host', 'port', 'user', 'pass', 'from', 'to'],
      },
    ]

    for (const testCase of cases) {
      const created = await client.post('/api/notifications', {
        name: `渠道 ${testCase.type}`,
        type: testCase.type,
        config: testCase.config,
      })
      expect(created.statusCode, testCase.type).toBe(201)
      const dto = created.json<NotificationChannelDto>()
      expect(dto.configuredFields, testCase.type).toEqual(testCase.fields)
      for (const value of Object.values(testCase.config)) expect(created.body).not.toContain(value)
    }

    const missing = await client.post('/api/notifications', {
      name: '钉钉不填加签密钥',
      type: 'dingtalk',
      config: { webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=demo' },
    })
    expect(missing.statusCode).toBe(201) // secret 可选

    const badPort = await client.post('/api/notifications', {
      name: '坏端口',
      type: 'email',
      config: {
        host: 'smtp.example.com',
        port: '99999',
        user: 'u@example.com',
        pass: 'p',
        from: 'from@example.com',
        to: 'to@example.com',
      },
    })
    expect(badPort.statusCode).toBe(400)
    expect(badPort.json().error.code).toBe('VALIDATION_ERROR')

    const badEmail = await client.post('/api/notifications', {
      name: '坏邮箱',
      type: 'email',
      config: { host: 'smtp.example.com', port: '587', user: 'u', pass: 'p', from: 'bad', to: 'to@example.com' },
    })
    expect(badEmail.statusCode).toBe(400)
  })

  it('向扩展渠道发送测试通知时生成正确的请求', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)

    const calls: { url: string; init: RequestInit; body: any }[] = []
    const originalFetch = globalThis.fetch
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: RequestInit) => {
        const url = String(input)
        const body = init?.body ? JSON.parse(String(init.body)) : null
        calls.push({ url, init: init ?? {}, body })
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
      }),
    )
    try {
      const channels: { type: string; config: Record<string, string>; match: string }[] = [
        { type: 'wecom', config: { webhookUrl: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=demo' }, match: 'wecom' },
        {
          type: 'dingtalk',
          config: { webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=demo', secret: 'SEC-demo' },
          match: 'dingtalk',
        },
        {
          type: 'feishu',
          config: { webhookUrl: 'https://open.feishu.cn/open-apis/bot/v2/hook/demo', secret: 'SEC-demo' },
          match: 'feishu',
        },
        { type: 'bark', config: { key: 'bark-demo-key' }, match: 'bark' },
        { type: 'ntfy', config: { topic: 'rewards-demo', serverUrl: 'https://ntfy.example.com', token: 'tk_demo' }, match: 'ntfy' },
        { type: 'gotify', config: { serverUrl: 'https://gotify.example.com', appToken: 'gotify-demo-token' }, match: 'gotify' },
        { type: 'pushdeer', config: { pushkey: 'PD-demo-key' }, match: 'pushdeer' },
        { type: 'discord', config: { webhookUrl: 'https://discord.com/api/webhooks/1/demo' }, match: 'discord' },
        { type: 'slack', config: { webhookUrl: 'https://hooks.slack.com/services/T/B/X' }, match: 'slack' },
      ]
      for (const channel of channels) {
        const created = await client.post('/api/notifications', {
          name: `测试 ${channel.type}`,
          type: channel.type,
          config: channel.config,
        })
        expect(created.statusCode, channel.type).toBe(201)
        const id = created.json<NotificationChannelDto>().id
        const sent = await client.post(`/api/notifications/${id}/test`)
        expect(sent.statusCode, channel.type).toBe(200)
      }

      expect(calls).toHaveLength(channels.length)
      const byUrl = (part: string) => calls.find((call) => call.url.includes(part))
      expect(byUrl('qyapi.weixin.qq.com')).toMatchObject({ body: { msgtype: 'markdown' } })
      const ding = byUrl('oapi.dingtalk.com')
      expect(ding?.body).toMatchObject({ msgtype: 'markdown' })
      const dingUrl = new URL(ding!.url)
      expect(dingUrl.searchParams.get('timestamp')).toBeTruthy()
      expect(dingUrl.searchParams.get('sign')).toBeTruthy()
      const feishu = byUrl('open.feishu.cn')
      expect(feishu?.body).toMatchObject({ msg_type: 'text' })
      expect(feishu?.body.sign).toBeTruthy()
      expect(feishu?.body.timestamp).toBeTruthy()
      expect(byUrl('api.day.app/push')?.body).toMatchObject({ device_key: 'bark-demo-key' })
      expect(byUrl('ntfy.example.com')?.body).toMatchObject({ topic: 'rewards-demo' })
      expect(byUrl('ntfy.example.com')?.init.headers).toMatchObject({ authorization: 'Bearer tk_demo' })
      expect(byUrl('gotify.example.com/message?token=gotify-demo-token')).toBeTruthy()
      expect(byUrl('api2.pushdeer.com/message/push')?.body).toMatchObject({ pushkey: 'PD-demo-key' })
      expect(byUrl('discord.com/api/webhooks')?.body).toMatchObject({ username: 'Rewards Console' })
      expect(byUrl('hooks.slack.com/services')?.body.text).toContain('Rewards Console')
    } finally {
      vi.stubGlobal('fetch', originalFetch)
    }
  })

  it('SMTP 邮件渠道通过 nodemailer 发送测试邮件', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const sendMail = vi.fn().mockResolvedValue({ messageId: 'demo' })
    const close = vi.fn()
    const transportSpy = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail, close } as any)
    try {
      const created = await client.post('/api/notifications', {
        name: 'SMTP 测试',
        type: 'email',
        config: {
          host: 'smtp.example.com',
          port: '465',
          user: 'mailer@example.com',
          pass: 'smtp-demo-pass',
          from: 'mailer@example.com',
          to: 'to@example.com',
        },
      })
      expect(created.statusCode).toBe(201)
      const sent = await client.post(`/api/notifications/${created.json<NotificationChannelDto>().id}/test`)
      expect(sent.statusCode).toBe(200)
      expect(transportSpy).toHaveBeenCalledWith(
        expect.objectContaining({ host: 'smtp.example.com', port: 465, secure: true }),
      )
      expect(sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'mailer@example.com',
          to: 'to@example.com',
          subject: 'Rewards Console 测试通知',
        }),
      )
      expect(close).toHaveBeenCalled()
    } finally {
      transportSpy.mockRestore()
    }
  })


  it('多账号立即运行共享批次：全部结束后只发送一条合并通知', async () => {
    const capture = await startCaptureServer()
    testApp = await createTestApp({ fakeDelayMs: 15 })
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const first = await createAccount(client, { name: '小满', email: 'batch-a@example.com' })
    const second = await createAccount(client, { name: '林溪', email: 'batch-b@example.com' })
    await connectAccount(client, first.id)
    await connectAccount(client, second.id)
    const channel = await client.post('/api/notifications', {
      name: '批次通知',
      type: 'webhook',
      events: ['run.succeeded', 'run.partial', 'run.failed', 'run.needs_human'],
      config: { url: `${capture.baseUrl}/batch` },
    })
    expect(channel.statusCode).toBe(201)

    const started = await client.post('/api/runs/batch', { accountIds: [first.id, second.id] })
    expect(started.statusCode).toBe(201)
    const batch = started.json<{ batchId: string | null; runs: { id: string; batchId: string | null }[]; failures: unknown[] }>()
    expect(batch.batchId).toBeTruthy()
    expect(batch.runs).toHaveLength(2)
    expect(batch.runs.every((run) => run.batchId === batch.batchId)).toBe(true)
    expect(batch.failures).toEqual([])

    await new Promise<void>((resolve, reject) => {
      const deadline = Date.now() + 8_000
      const timer = setInterval(() => {
        const done = batch.runs.every((run) => {
          const detail = testApp!.ctx.runs.getDetail(run.id)
          return ['succeeded', 'partial', 'failed', 'needs_human', 'cancelled', 'interrupted'].includes(detail.run.status)
        })
        if (done) {
          clearInterval(timer)
          resolve()
        } else if (Date.now() > deadline) {
          clearInterval(timer)
          reject(new Error('batch runs did not finish'))
        }
      }, 20)
    })
    const waitStart = Date.now()
    while (capture.messages.length < 1 && Date.now() - waitStart < 4_000) await new Promise((r) => setTimeout(r, 20))
    await new Promise((r) => setTimeout(r, 350))
    expect(capture.messages).toHaveLength(1)
    const body = JSON.parse(capture.messages[0]!.body) as { event: string; title: string; text: string }
    expect(body.event).toBe('run.succeeded')
    expect(body.title).toContain('2 个账号')
    expect(body.text).toContain('批次：立即运行')
    expect(body.text).toContain('小满')
    expect(body.text).toContain('林溪')
    expect(body.text).toContain('汇总：2 个账号')
    expect(capture.messages[0]!.url).toBe('/batch')
  })

  it('计划立即触发也按批次合并，只发一条通知', async () => {
    const capture = await startCaptureServer()
    testApp = await createTestApp({ fakeDelayMs: 10 })
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    const first = await createAccount(client, { name: '一号', email: 'plan-batch-a@example.com' })
    const second = await createAccount(client, { name: '二号', email: 'plan-batch-b@example.com' })
    await connectAccount(client, first.id)
    await connectAccount(client, second.id)
    const channel = await client.post('/api/notifications', {
      name: '计划批次通知',
      type: 'webhook',
      events: ['run.succeeded'],
      config: { url: `${capture.baseUrl}/plan` },
    })
    expect(channel.statusCode).toBe(201)
    const created = await client.post('/api/schedules', {
      name: '统一通知验证',
      cronExpr: '0 8 * * *',
      timezone: 'Asia/Shanghai',
      accountIds: [first.id, second.id],
      taskIds: ['session.check'],
      randomWindowMinutes: 0,
    })
    expect(created.statusCode).toBe(201)
    const scheduleId = created.json<{ id: string }>().id
    const triggered = await client.post(`/api/schedules/${scheduleId}/trigger`)
    expect(triggered.json()).toEqual({ queued: 2, skipped: 0 })
    const deadline = Date.now() + 8_000
    while (capture.messages.length < 1 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20))
    await new Promise((r) => setTimeout(r, 350))
    expect(capture.messages).toHaveLength(1)
    const body = JSON.parse(capture.messages[0]!.body) as { event: string; title: string; text: string }
    expect(body.event).toBe('run.succeeded')
    expect(body.title).toContain('2 个账号')
    expect(body.text).toContain('批次：统一通知验证')
    expect(body.text).toContain('一号')
    expect(body.text).toContain('二号')
  })

})
