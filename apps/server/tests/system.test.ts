import { afterEach, describe, expect, it } from 'vitest'
import type { SettingsDto } from '@rewards-console/contracts'
import { clientFor, createTestApp, setupAdmin, type TestApp } from './helpers'

let testApp: TestApp | undefined

afterEach(async () => {
  if (testApp) {
    await testApp.close()
    testApp = undefined
  }
})

describe('设置与系统接口', () => {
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
      timezone: 'Asia/Shanghai',
      maxConcurrency: 1,
      user: { username: 'admin' },
      stats: { accounts: 0, runs: 0, schedules: 0 },
      liveDesktopUrl: null,
    })
    expect(settings.json<SettingsDto>()).not.toHaveProperty('mode')
    expect(settings.json<SettingsDto>()).not.toHaveProperty('demoSeedAvailable')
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

  it('校验时区与并发设置，并清理旧版遗留的 mode 设置', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const client = clientFor(testApp.app, cookie)
    testApp.ctx.db.prepare("INSERT INTO app_settings (key, value) VALUES ('mode', 'demo')").run()

    const badTimezone = await client.patch('/api/settings', { timezone: 'Nowhere/City' })
    expect(badTimezone.statusCode).toBe(400)
    expect(badTimezone.json().error.code).toBe('INVALID_TIMEZONE')

    const badConcurrency = await client.patch('/api/settings', { maxConcurrency: 9 })
    expect(badConcurrency.statusCode).toBe(400)

    const concurrency = await client.patch('/api/settings', { maxConcurrency: 2 })
    expect(concurrency.statusCode).toBe(200)
    expect(concurrency.json<SettingsDto>().maxConcurrency).toBe(2)

    const timezone = await client.patch('/api/settings', { timezone: 'UTC' })
    expect(timezone.statusCode).toBe(200)
    expect(timezone.json<SettingsDto>().timezone).toBe('UTC')

    const modeRow = testApp.ctx.db.prepare("SELECT value FROM app_settings WHERE key = 'mode'").get()
    expect(modeRow).toBeUndefined()
  })
})
