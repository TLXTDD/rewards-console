import { afterEach, describe, expect, it } from 'vitest'
import { ADMIN_PASSWORD, ADMIN_USERNAME, clientFor, cookieFromResponse, createTestApp, setupAdmin, type TestApp } from './helpers'

let testApp: TestApp | undefined

afterEach(async () => {
  if (testApp) {
    await testApp.close()
    testApp = undefined
  }
})

describe('认证与首次初始化', () => {
  it('完成初始化、保护 API 路由、退出后重新登录', async () => {
    testApp = await createTestApp()
    const { app } = testApp

    const initialStatus = await app.inject({ method: 'GET', url: '/api/auth/status' })
    expect(initialStatus.statusCode).toBe(200)
    expect(initialStatus.json()).toEqual({ setupRequired: true, authenticated: false })

    const unauthorized = await app.inject({ method: 'GET', url: '/api/accounts' })
    expect(unauthorized.statusCode).toBe(401)
    expect(unauthorized.json().error.code).toBe('UNAUTHORIZED')

    const shortPassword = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: ADMIN_USERNAME, password: 'short' },
    })
    expect(shortPassword.statusCode).toBe(400)
    expect(shortPassword.json().error.code).toBe('VALIDATION_ERROR')

    const setup = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
    })
    expect(setup.statusCode).toBe(201)
    expect(setup.json()).toEqual({ username: ADMIN_USERNAME })
    const cookie = cookieFromResponse(setup)
    expect(cookie.startsWith('rc_session=')).toBe(true)

    const status = await app.inject({ method: 'GET', url: '/api/auth/status', headers: { cookie } })
    expect(status.json()).toMatchObject({ setupRequired: false, authenticated: true, user: { username: ADMIN_USERNAME } })

    const client = clientFor(app, cookie)
    const accounts = await client.get('/api/accounts')
    expect(accounts.statusCode).toBe(200)
    expect(accounts.json()).toEqual([])

    const secondSetup = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'another', password: ADMIN_PASSWORD },
    })
    expect(secondSetup.statusCode).toBe(409)
    expect(secondSetup.json().error.code).toBe('SETUP_COMPLETE')

    const logout = await client.post('/api/auth/logout')
    expect(logout.statusCode).toBe(200)
    expect((await client.get('/api/accounts')).statusCode).toBe(401)

    const wrongPassword = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: ADMIN_USERNAME, password: 'definitely wrong' },
    })
    expect(wrongPassword.statusCode).toBe(401)

    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
    })
    expect(login.statusCode).toBe(200)
    expect((await app.inject({ method: 'GET', url: '/api/accounts', headers: { cookie: cookieFromResponse(login) } })).statusCode).toBe(200)
  })

  it('对连续失败的登录尝试进行冷却限流', async () => {
    testApp = await createTestApp()
    await setupAdmin(testApp.app)
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await testApp.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: ADMIN_USERNAME, password: 'wrong password' },
      })
      expect(response.statusCode).toBe(401)
    }
    const blocked = await testApp.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
    })
    expect(blocked.statusCode).toBe(429)
    expect(blocked.json().error.code).toBe('LOGIN_THROTTLED')
  })

  it('修改密码后吊销旧会话并换发新的 Cookie', async () => {
    testApp = await createTestApp()
    const firstCookie = await setupAdmin(testApp.app)
    const firstClient = clientFor(testApp.app, firstCookie)

    const wrongCurrent = await firstClient.post('/api/auth/password', {
      currentPassword: 'not the current password',
      newPassword: 'a new long password',
    })
    expect(wrongCurrent.statusCode).toBe(400)
    expect(wrongCurrent.json().error.code).toBe('INVALID_PASSWORD')

    const changed = await firstClient.post('/api/auth/password', {
      currentPassword: ADMIN_PASSWORD,
      newPassword: 'a new long password',
    })
    expect(changed.statusCode).toBe(200)
    const secondCookie = cookieFromResponse(changed)
    expect(secondCookie).not.toBe(firstCookie)

    expect((await firstClient.get('/api/accounts')).statusCode).toBe(401)
    expect((await clientFor(testApp.app, secondCookie).get('/api/accounts')).statusCode).toBe(200)

    const oldLogin = await testApp.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
    })
    expect(oldLogin.statusCode).toBe(401)

    const newLogin = await testApp.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: ADMIN_USERNAME, password: 'a new long password' },
    })
    expect(newLogin.statusCode).toBe(200)
  })

  it('拒绝跨源的写请求', async () => {
    testApp = await createTestApp()
    const cookie = await setupAdmin(testApp.app)
    const response = await testApp.app.inject({
      method: 'POST',
      url: '/api/accounts',
      headers: { cookie, origin: 'https://evil.example' },
      payload: { name: 'X', email: 'x@example.com' },
    })
    expect(response.statusCode).toBe(403)
    expect(response.json().error.code).toBe('BAD_ORIGIN')
  })
})
