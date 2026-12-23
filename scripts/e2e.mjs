#!/usr/bin/env node
/**
 * Rewards Console — live-only 浏览器端到端冒烟测试。
 *
 * 测试服务由 scripts/e2e-server.mts 启动，使用测试运行器代替 Playwright Chromium，
 * 不访问 Microsoft；生产服务（apps/server/src/index.ts）始终使用真实浏览器。
 *
 * 用法：
 *   pnpm build
 *   pnpm e2e
 *
 * 环境变量：
 *   E2E_BROWSER_PATH   Chromium/Chrome/Edge 可执行文件路径。
 *   E2E_HEADED=1       以可见窗口运行浏览器。
 *   E2E_SCREENSHOT_DIR 保存关键步骤截图到此目录。
 */
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { access, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer as createNetServer } from 'node:net'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const requireFromServer = createRequire(path.join(ROOT, 'apps/server/package.json'))

const ADMIN_USER = 'e2e-admin'
const INITIAL_PASSWORD = 'E2E-Password-2026!'
const NEW_PASSWORD = 'E2E-New-Password-2026!'
const ACCOUNT_NAME = '小满'
const SECOND_ACCOUNT_NAME = '林溪'
const WEBHOOK_NAME = '本地 Webhook'
const SERVERCHAN_NAME = 'Server酱（仅配置）'
const SHOT_DIR = process.env.E2E_SCREENSHOT_DIR ? path.resolve(process.env.E2E_SCREENSHOT_DIR) : null

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function check(condition, message) {
  if (!condition) throw new Error(`断言失败：${message}`)
  console.log(`  ✓ ${message}`)
}

async function step(title, fn) {
  console.log(`\n▶ ${title}`)
  const started = Date.now()
  await fn()
  console.log(`  · 完成（${((Date.now() - started) / 1000).toFixed(1)}s）`)
}

function findChromiumExecutable() {
  const explicit = process.env.E2E_BROWSER_PATH
  if (explicit) return existsSync(explicit) ? explicit : null
  const candidates = []
  if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    )
  } else if (process.platform === 'win32') {
    const programFiles = process.env['PROGRAMFILES'] ?? 'C:\\Program Files'
    const programFilesX86 = process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)'
    candidates.push(
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    )
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium',
      '/usr/bin/microsoft-edge',
    )
  }
  return candidates.find((candidate) => existsSync(candidate)) ?? undefined
}

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = createNetServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : null
      server.close(() => (port ? resolve(port) : reject(new Error('无法分配端口'))))
    })
  })
}

async function waitForHealth(base, serverState) {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (serverState.exited) {
      throw new Error(`服务端提前退出（code=${serverState.code}）。\n${serverState.logs.join('\n')}`)
    }
    try {
      const response = await fetch(`${base}/api/health`)
      if (response.ok) return
    } catch {
      // 尚未就绪
    }
    await sleep(150)
  }
  throw new Error(`服务端 30 秒内没有就绪。\n${serverState.logs.join('\n')}`)
}

async function stopServer(server) {
  if (!server || server.exitCode !== null || server.killed) return
  server.kill('SIGTERM')
  const closed = await Promise.race([
    new Promise((resolve) => server.once('exit', () => resolve(true))),
    sleep(5_000).then(() => false),
  ])
  if (!closed) {
    server.kill('SIGKILL')
    await sleep(300)
  }
}

async function runE2E() {
  const distIndex = path.join(ROOT, 'apps/web/dist/index.html')
  try {
    await access(distIndex)
  } catch {
    throw new Error('找不到 apps/web/dist/index.html。请先运行 `pnpm build`，再运行 `pnpm e2e`。')
  }

  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'rewards-console-e2e-'))
  const serverState = { logs: [], exited: false, code: null }
  const tsxCli = requireFromServer.resolve('tsx/cli')
  const desktopServer = http.createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end(
      '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>noVNC 测试页</title></head><body><h1>远程登录桌面（E2E 测试页）</h1></body></html>',
    )
  })
  await new Promise((resolve, reject) => {
    desktopServer.once('error', reject)
    desktopServer.listen(0, '127.0.0.1', resolve)
  })
  const desktopUrl = `http://127.0.0.1:${desktopServer.address().port}/vnc.html?autoconnect=true&resize=scale`
  const server = spawn(process.execPath, [tsxCli, 'scripts/e2e-server.mts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      COOKIE_SECURE: 'false',
      E2E_FAKE_DELAY_MS: '20',
      LIVE_DESKTOP_URL: desktopUrl,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stdout.on('data', (chunk) => {
    for (const line of String(chunk).split('\n').filter(Boolean)) serverState.logs.push(line)
    if (process.env.E2E_VERBOSE === '1') process.stdout.write(String(chunk))
  })
  server.stderr.on('data', (chunk) => {
    for (const line of String(chunk).split('\n').filter(Boolean)) serverState.logs.push(line)
    if (process.env.E2E_VERBOSE === '1') process.stderr.write(String(chunk))
  })
  server.on('exit', (code) => {
    serverState.exited = true
    serverState.code = code
  })

  let browser = null
  let context = null
  let page = null
  let hookServer = null
  const receivedHooks = []
  let failure = null
  let firstRunId = null
  let retryRunId = null
  const startedAt = Date.now()

  try {
    console.log(`Rewards Console 端到端测试（live-only 测试运行器）— ${base} · 数据目录=${dataDir}`)
    await waitForHealth(base, serverState)
    if (SHOT_DIR) await mkdir(SHOT_DIR, { recursive: true })

    const executablePath = findChromiumExecutable()
    if (process.env.E2E_BROWSER_PATH && !executablePath) {
      throw new Error(`E2E_BROWSER_PATH 不存在：${process.env.E2E_BROWSER_PATH}`)
    }
    try {
      browser = await chromium.launch({
        headless: process.env.E2E_HEADED !== '1',
        executablePath: executablePath ?? undefined,
      })
    } catch (error) {
      throw new Error(
        `无法启动浏览器。请安装 Playwright Chromium，或通过 E2E_BROWSER_PATH 指定 Chromium/Chrome/Edge。\n${error instanceof Error ? error.message : String(error)}`,
      )
    }

    context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      baseURL: base,
    })
    page = await context.newPage()
    page.setDefaultTimeout(15_000)

    const consoleErrors = []
    const onConsole = (message) => {
      if (message.type() !== 'error') return
      const text = message.text()
      if (/status of 401/.test(text)) return
      const source = message.location()?.url
      consoleErrors.push(source ? `${text} @ ${source}` : text)
    }
    page.on('console', onConsole)
    page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`))
    const unexpectedResponses = []
    page.on('response', (response) => {
      if (response.status() >= 500) unexpectedResponses.push(`${response.status()} ${response.url()}`)
    })
    const badResponses = []
    page.on('response', (response) => {
      if (response.status() >= 400) badResponses.push(`${response.status()} ${response.request().method()} ${response.url()}`)
    })

    const shot = async (name) => {
      if (!SHOT_DIR) return
      await page.screenshot({ path: path.join(SHOT_DIR, name), fullPage: true })
    }
    const getJson = async (pathname) => {
      const response = await context.request.get(`${base}${pathname}`)
      if (!response.ok()) throw new Error(`GET ${pathname} → ${response.status()} ${await response.text()}`)
      return response.json()
    }
    const poll = async (fn, label, timeout = 15_000, interval = 120) => {
      const deadline = Date.now() + timeout
      let lastError = null
      while (Date.now() < deadline) {
        try {
          const value = await fn()
          if (value) return value
        } catch (error) {
          lastError = error
        }
        await sleep(interval)
      }
      throw new Error(`等待超时：${label}${lastError ? `（${lastError.message}）` : ''}`)
    }
    const hasHorizontalOverflow = async () =>
      await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)

    // ---------------------------------------------------------------------
    // 1. 首次初始化与空概览
    // ---------------------------------------------------------------------
    await step('首次启动：初始化管理员并看到 live-only 空状态', async () => {
      await page.goto(`${base}/`, { waitUntil: 'networkidle' })
      check(new URL(page.url()).pathname === '/setup', '未初始化时重定向到 /setup')
      check((await page.locator('body').innerText()).includes('先创建你的管理员'), '展示初始化管理员表单')
      await page.fill('#auth-username', ADMIN_USER)
      await page.fill('#auth-password', INITIAL_PASSWORD)
      await page.fill('#auth-confirm', INITIAL_PASSWORD)
      await Promise.all([
        page.waitForURL(`${base}/`),
        page.getByRole('button', { name: '创建管理员并进入', exact: true }).click(),
      ])
      await page.locator('.page-head h1').waitFor()
      await page.waitForFunction(
        (name) => document.querySelector('.page-head h1')?.textContent?.includes(name),
        ADMIN_USER,
      )
      check((await page.locator('.page-head h1').innerText()).includes(ADMIN_USER), '初始化后自动登录并进入概览')
      await page.locator('.empty-hero').waitFor()
      const bodyText = await page.locator('body').innerText()
      check(bodyText.includes('从第一个账号开始'), '空状态解释从第一个账号开始')
      check(!bodyText.includes('演示模式') && !bodyText.includes('载入演示数据'), '页面不再出现演示模式或演示数据入口')
      check((await page.locator('.mode-banner').innerText()).includes('浏览器自动执行'), '展示浏览器自动执行说明')
      const settings = await getJson('/api/settings')
      check(!('mode' in settings) && !('demoSeedAvailable' in settings), '设置接口不再暴露 mode / demoSeedAvailable')
      const demoSeed = await context.request.post(`${base}/api/demo/seed`)
      check(demoSeed.status() === 404, '旧的 /api/demo/seed 入口已删除')
      await shot('01-empty-overview.png')
    })

    // ---------------------------------------------------------------------
    // 2. 添加账号、连接并运行
    // ---------------------------------------------------------------------
    let xiaoman = null
    await step('通过界面添加账号 → 连接 → 运行 5 个任务', async () => {
      await page.getByRole('button', { name: '添加第一个账号', exact: true }).click()
      const dialog = page.locator('dialog.modal[open]')
      await dialog.waitFor()
      await page.fill('#account-name', ACCOUNT_NAME)
      await page.fill('#account-email', 'xiaoman@example.com')
      const [createResponse] = await Promise.all([
        page.waitForResponse((response) => response.url() === `${base}/api/accounts` && response.request().method() === 'POST'),
        dialog.getByRole('button', { name: '创建账号', exact: true }).click(),
      ])
      check(createResponse.status() === 201, '创建账号返回 201')
      await dialog.waitFor({ state: 'hidden' })
      const accounts = await getJson('/api/accounts')
      xiaoman = accounts.find((account) => account.name === ACCOUNT_NAME)
      check(Boolean(xiaoman), '账号列表中出现小满')
      check(xiaoman.enabledTaskCount === 5, '新账号默认启用 5 个任务')

      await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' })
      await page.locator('.account-row').filter({ hasText: ACCOUNT_NAME }).locator('.account-name-link').click()
      await page.waitForURL(new RegExp(`/accounts/${xiaoman.id}$`))
      await page.locator('.account-title-row h1').waitFor()
      check((await page.locator('.account-title-row h1').innerText()) === ACCOUNT_NAME, '进入账号详情')

      const desktopPagePromise = context.waitForEvent('page')
      const [connectResponse, desktopPage] = await Promise.all([
        page.waitForResponse(
          (response) => response.url() === `${base}/api/accounts/${xiaoman.id}/connect` && response.request().method() === 'POST',
        ),
        desktopPagePromise,
        page.getByRole('button', { name: '连接账号', exact: true }).click(),
      ])
      check(connectResponse.status() === 200, 'POST /accounts/:id/connect 返回 200')
      await desktopPage.waitForURL(desktopUrl, { timeout: 10_000 })
      check((await desktopPage.locator('h1').innerText()).includes('远程登录桌面'), '连接账号会自动打开远程桌面标签页')
      await page.locator('.account-title-row .pill').filter({ hasText: '已连接' }).waitFor()
      await page.locator('.account-hero-actions').getByRole('button', { name: '立即运行', exact: true }).waitFor()
      await page.waitForTimeout(200)
      await shot('04-account-detail-connected.png')

      const [reloginResponse] = await Promise.all([
        page.waitForResponse(
          (response) => response.url() === `${base}/api/accounts/${xiaoman.id}/connect` && response.request().method() === 'POST',
        ),
        page.getByRole('button', { name: '重新登录', exact: true }).click(),
      ])
      check(reloginResponse.status() === 200, '重新登录接口返回 200')
      await page.waitForTimeout(300)
      check(context.pages().length === 2, '重新登录复用已打开的远程桌面标签页，不重复弹窗')

      await page.locator('.account-hero-actions').getByRole('button', { name: '立即运行', exact: true }).click()
      const runDialog = page.locator('dialog.modal[open]')
      await runDialog.waitFor()
      await page.waitForTimeout(250)
      check((await runDialog.locator('.check-card:has(input:checked)').count()) === 1, '账号详情入口只预选 1 个已连接账号')
      const [runResponse] = await Promise.all([
        page.waitForResponse((response) => response.url() === `${base}/api/runs` && response.request().method() === 'POST'),
        runDialog.getByRole('button', { name: /^运行 1 个账号$/ }).click(),
      ])
      check(runResponse.status() === 201, 'POST /api/runs 返回 201')
      const createdRun = await runResponse.json()
      firstRunId = createdRun.id
      await runDialog.waitFor({ state: 'hidden', timeout: 10_000 })

      let streamResponse = null
      const onResponse = (response) => {
        if (response.url() === `${base}/api/runs/${firstRunId}/stream`) streamResponse = response
      }
      page.on('response', onResponse)
      await page.goto(`${base}/runs/${firstRunId}`, { waitUntil: 'domcontentloaded' })
      await page.locator('.run-hero h1').waitFor()
      check((await page.locator('.run-hero h1').innerText()).includes(ACCOUNT_NAME), '运行详情标题显示账号名')
      await page.locator('.stream-state').filter({ hasText: '日志已结束' }).waitFor({ timeout: 30_000 })
      page.off('response', onResponse)
      check(Boolean(streamResponse), '打开详情时发起了 /stream SSE 请求')
      check((await page.locator('.step-item').count()) === 5, '步骤时间线显示 5 个任务')
      check((await page.locator('.step-item .step-number').count()) === 5, '步骤编号完整')
      const detail = await getJson(`/api/runs/${firstRunId}`)
      check(detail.run.status === 'succeeded', '运行最终状态为 succeeded')
      check(detail.steps.every((item) => item.status === 'success'), '5 个步骤全部 success')
      check(detail.run.summary.includes('+103'), '成功摘要显示 +103 积分')
      await page.waitForTimeout(200)
      await shot('05-run-detail-complete.png')

      const [retryResponse] = await Promise.all([
        page.waitForResponse(
          (response) => response.url() === `${base}/api/runs/${firstRunId}/retry` && response.request().method() === 'POST',
        ),
        page.getByRole('button', { name: '再次运行', exact: true }).click(),
      ])
      check(retryResponse.status() === 201, 'POST /api/runs/:id/retry 返回 201')
      const retryRun = await retryResponse.json()
      retryRunId = retryRun.id
      await page.waitForURL(new RegExp(`/runs/${retryRunId}$`), { timeout: 15_000 })
      await page.locator('.stream-state').filter({ hasText: '日志已结束' }).waitFor({ timeout: 20_000 })
      const retryDetail = await getJson(`/api/runs/${retryRunId}`)
      check(retryDetail.steps.length === 5 && retryDetail.steps.every((item) => item.status === 'skipped'), '重试的 5 个步骤全部 skipped')
      check(retryDetail.run.summary.includes('跳过 5 项'), '重试摘要说明跳过 5 项')
      const afterRetry = (await getJson('/api/accounts')).find((account) => account.id === xiaoman.id)
      check(afterRetry.points === 103, '重试没有重复加积分')
    })

    let linxi = null
    await step('添加第二个账号并运行，验证多账号概览与积分', async () => {
      const created = await context.request.post(`${base}/api/accounts`, {
        data: { name: SECOND_ACCOUNT_NAME, email: 'linxi@example.com' },
      })
      check(created.status() === 201, 'API 创建第二个账号成功')
      linxi = await created.json()
      const connected = await context.request.post(`${base}/api/accounts/${linxi.id}/connect`)
      check(connected.status() === 200, '连接第二个账号成功')
      const run = await context.request.post(`${base}/api/runs`, { data: { accountId: linxi.id } })
      check(run.status() === 201, '第二个账号创建运行成功')
      const runId = (await run.json()).id
      await poll(async () => {
        const d = await getJson(`/api/runs/${runId}`)
        return d.run.status === 'succeeded' ? d : null
      }, '第二个账号运行完成')
      await page.goto(`${base}/`, { waitUntil: 'networkidle' })
      await page.waitForFunction(() => document.body.innerText.includes('206'), null, { timeout: 15_000 })
      check((await page.locator('.today-row').count()) === 2, '今日账号进度显示 2 个账号')
      check((await page.locator('.stat-card').count()) === 4, '概览展示 4 张指标卡')
      check((await page.locator('.trend-svg').count()) > 0, '概览展示积分走势 SVG')
      await shot('02-overview.png')
    })

    await step('验证主要页面可打开且没有演示残留', async () => {
      const pageSpecs = [
        ['/accounts', '你的 Rewards 账号'],
        ['/tasks', '任务目录'],
        ['/schedules', '计划'],
        ['/runs', '每一次运行'],
        ['/points', '积分的来路'],
        ['/notifications', '让它来告诉你结果'],
        ['/settings', '设置'],
      ]
      for (const [pathname, heading] of pageSpecs) {
        await page.goto(`${base}${pathname}`, { waitUntil: 'networkidle' })
        await page.locator('h1').first().waitFor()
        const h1 = await page.locator('h1').first().innerText()
        check(h1.includes(heading), `${pathname} 渲染标题「${heading}」`)
        check(!(await page.locator('.error-state').count()), `${pathname} 没有错误提示`)
        check(!(await hasHorizontalOverflow()), `${pathname} 桌面宽度无横向溢出`)
        check(!(await page.locator('body').innerText()).includes('演示模式'), `${pathname} 不出现演示模式文案`)
      }
      await page.goto(`${base}/tasks`, { waitUntil: 'networkidle' })
      check((await page.locator('.task-card').count()) === 5, '任务目录有 5 张任务卡')
      check((await page.locator('body').innerText()).includes('日常任务'), '任务目录包含日常任务')
      await shot('11-tasks-page.png')
      await page.locator('.task-card').filter({ hasText: '必应搜索打卡' }).getByRole('button', { name: '管理账号与配置' }).click()
      const drawer = page.locator('dialog.modal[open]')
      await drawer.waitFor()
      check((await drawer.innerText()).includes(ACCOUNT_NAME), '任务配置抽屉列出账号')
      await drawer.getByRole('button', { name: '完成', exact: true }).click()
      await drawer.waitFor({ state: 'hidden' })
    })

    // ---------------------------------------------------------------------
    // 3. 通知渠道与计划
    // ---------------------------------------------------------------------
    let webhookChannel = null
    await step('创建 Webhook 与 Server酱渠道 → 发送测试 → 按事件通知', async () => {
      hookServer = http.createServer((request, response) => {
        let body = ''
        request.on('data', (chunk) => (body += chunk))
        request.on('end', () => {
          receivedHooks.push({ method: request.method, path: request.url, body })
          response.writeHead(200, { 'content-type': 'application/json' })
          response.end('{"ok":true}')
        })
      })
      await new Promise((resolve, reject) => {
        hookServer.once('error', reject)
        hookServer.listen(0, '127.0.0.1', resolve)
      })
      const hookUrl = `http://127.0.0.1:${hookServer.address().port}/e2e-hook`

      await page.goto(`${base}/notifications`, { waitUntil: 'networkidle' })
      await page.getByRole('button', { name: '添加通知渠道', exact: true }).click()
      const dialog = page.locator('dialog.modal[open]')
      await dialog.waitFor()
      check((await page.locator('#notification-type option').count()) === 14, '通知渠道下拉框包含 14 种渠道')
      await page.selectOption('#notification-type', 'serverchan')
      check((await page.locator('#notification-field-sendKey').count()) === 1, '选择 Server酱后显示 SendKey 字段')
      await page.selectOption('#notification-type', 'webhook')
      await page.fill('#notification-name', WEBHOOK_NAME)
      await page.fill('#notification-field-url', hookUrl)
      await dialog.locator('.event-choice').filter({ hasText: '运行成功' }).locator('input[type=checkbox]').check()
      const [createResponse] = await Promise.all([
        page.waitForResponse((response) => response.url() === `${base}/api/notifications` && response.request().method() === 'POST'),
        dialog.getByRole('button', { name: '添加渠道', exact: true }).click(),
      ])
      check(createResponse.status() === 201, 'POST /api/notifications 返回 201')
      webhookChannel = await createResponse.json()
      check(!('config' in webhookChannel) && webhookChannel.configuredFields.includes('url'), 'API 不回传配置值，只返回字段名')
      await dialog.waitFor({ state: 'hidden' })
      const card = page.locator('.channel-card').filter({ hasText: WEBHOOK_NAME })
      await card.waitFor()
      const [testResponse] = await Promise.all([
        page.waitForResponse(
          (response) => response.url() === `${base}/api/notifications/${webhookChannel.id}/test` && response.request().method() === 'POST',
        ),
        card.getByRole('button', { name: '发送测试', exact: true }).click(),
      ])
      check(testResponse.status() === 200, '发送测试通知成功')
      const testHook = await poll(
        () => receivedHooks.map((item) => JSON.parse(item.body)).find((body) => body.event === 'test'),
        '本地 Webhook 收到测试通知',
        8_000,
      )
      check(testHook.title.includes('测试通知'), '测试通知标题正确')

      const serverchan = await context.request.post(`${base}/api/notifications`, {
        data: {
          name: SERVERCHAN_NAME,
          type: 'serverchan',
          enabled: false,
          events: ['run.failed'],
          config: { sendKey: 'SCT-e2e-placeholder' },
        },
      })
      check(serverchan.status() === 201, '创建 Server酱渠道成功（仅配置，不发送）')
      await page.reload({ waitUntil: 'networkidle' })
      check((await page.locator('.channel-card').count()) === 2, '通知页展示 Webhook 与 Server酱两个渠道')
      await shot('12-notifications.png')
    })

    await step('计划：随机错峰预览 → 编辑对话框 → 立即触发 2 个账号 → 合并一条通知 → 删除', async () => {
      const created = await context.request.post(`${base}/api/schedules`, {
        data: {
          name: '每日早晨巡航',
          cronExpr: '0 8 * * *',
          timezone: 'Asia/Shanghai',
          accountIds: [xiaoman.id, linxi.id],
          taskIds: ['session.check', 'rewards.search'],
          randomWindowMinutes: 30,
        },
      })
      check(created.status() === 201, '创建计划成功')
      const schedule = await created.json()
      check(schedule.randomWindowMinutes === 30, '计划保存随机错峰窗口 30 分钟')
      check(
        Array.isArray(schedule.accountNextRuns) &&
          schedule.accountNextRuns.length === 2 &&
          new Set(schedule.accountNextRuns.map((item) => item.runAt)).size === 2,
        '计划返回两个账号各自不同的下次随机时间',
      )
      await page.goto(`${base}/schedules`, { waitUntil: 'networkidle' })
      const scheduleCard = page.locator('.schedule-card').filter({ hasText: '每日早晨巡航' })
      await scheduleCard.waitFor()
      await scheduleCard.locator('.schedule-account-time strong').filter({ hasText: ACCOUNT_NAME }).waitFor()
      const cardText = await scheduleCard.innerText()
      check(cardText.includes('错峰 30 分钟'), '计划卡片显示随机错峰窗口')
      check(cardText.includes(ACCOUNT_NAME) && cardText.includes(SECOND_ACCOUNT_NAME), '计划卡片显示各账号独立的下次时间')
      check((await scheduleCard.locator('.schedule-account-time').count()) === 2, '计划卡片展示 2 个账号的时间')
      await shot('14-schedules.png')
      await scheduleCard.getByRole('button', { name: '编辑计划 每日早晨巡航' }).click()
      const scheduleDialog = page.locator('dialog.modal[open]')
      await scheduleDialog.waitFor()
      check((await page.inputValue('#schedule-random-window')) === '30', '编辑计划对话框显示随机错峰窗口')
      await scheduleDialog.getByRole('button', { name: '取消', exact: true }).click()
      await scheduleDialog.waitFor({ state: 'hidden' })

      const triggered = await context.request.post(`${base}/api/schedules/${schedule.id}/trigger`)
      check(triggered.status() === 200, '触发计划成功')
      const triggerBody = await triggered.json()
      check(triggerBody.queued === 2, '计划立即触发排队 2 个运行')
      const hook = await poll(
        () => receivedHooks.map((item) => JSON.parse(item.body)).find((body) => body.event === 'run.succeeded'),
        '本地 Webhook 收到 run.succeeded 通知',
        12_000,
      )
      check(hook.title.includes('2 个账号'), '统一通知标题说明 2 个账号')
      check(hook.text.includes(ACCOUNT_NAME) && hook.text.includes(SECOND_ACCOUNT_NAME), '统一通知正文包含两个账号')
      check(hook.text.includes('批次：每日早晨巡航'), '统一通知包含计划名')
      await page.waitForTimeout(800)
      const succeededHooks = receivedHooks
        .map((item) => JSON.parse(item.body))
        .filter((body) => body.event === 'run.succeeded')
      check(succeededHooks.length === 1, '2 个账号只发 1 条 run.succeeded 通知')
      const deleted = await context.request.delete(`${base}/api/schedules/${schedule.id}`)
      check(deleted.status() === 200, '删除计划成功')
    })

    await step('多账号立即运行：界面按批次提交，全部完成后只发一条合并通知', async () => {
      const succeededBefore = receivedHooks
        .map((item) => JSON.parse(item.body))
        .filter((body) => body.event === 'run.succeeded').length
      await page.goto(`${base}/`, { waitUntil: 'networkidle' })
      await page
        .locator('.topbar-actions')
        .getByRole('button', { name: '立即运行', exact: true })
        .click()
      const dialog = page.locator('dialog.modal[open]')
      await dialog.waitFor()
      await page.waitForTimeout(250)
      check((await dialog.locator('.check-card:has(input:checked)').count()) === 2, '立即运行默认选中 2 个已连接账号')
      const [batchResponse] = await Promise.all([
        page.waitForResponse(
          (response) => response.url() === `${base}/api/runs/batch` && response.request().method() === 'POST',
        ),
        dialog.getByRole('button', { name: /^运行 2 个账号$/ }).click(),
      ])
      check(batchResponse.status() === 201, 'POST /api/runs/batch 返回 201')
      const batch = await batchResponse.json()
      check(batch.runs.length === 2 && Boolean(batch.batchId), '批次接口返回共享 batchId 与 2 个运行')
      await dialog.waitFor({ state: 'hidden' })
      const hook = await poll(() => {
        const succeeded = receivedHooks
          .map((item) => JSON.parse(item.body))
          .filter((body) => body.event === 'run.succeeded')
        return succeeded.length > succeededBefore ? succeeded[succeeded.length - 1] : null
      }, '多账号立即运行完成并收到合并通知', 12_000)
      await page.waitForTimeout(800)
      const succeededAfter = receivedHooks
        .map((item) => JSON.parse(item.body))
        .filter((body) => body.event === 'run.succeeded').length
      check(succeededAfter === succeededBefore + 1, '2 个账号立即运行也只发 1 条合并通知')
      check(hook.title.includes('2 个账号'), '合并通知标题说明 2 个账号')
      check(hook.text.includes('批次：立即运行'), '合并通知包含手动批次名称')
      check(hook.text.includes(ACCOUNT_NAME) && hook.text.includes(SECOND_ACCOUNT_NAME), '合并通知列出两个账号')
    })

    // ---------------------------------------------------------------------
    // 4. 设置、安全、移动端
    // ---------------------------------------------------------------------
    await step('设置：保存时区与并发并恢复，无模式切换入口', async () => {
      await page.goto(`${base}/settings`, { waitUntil: 'networkidle' })
      const text = await page.locator('body').innerText()
      check(text.includes('浏览器自动执行'), '设置页说明浏览器自动执行')
      check(!text.includes('演示模式') && !text.includes('切换到真实模式'), '设置页没有模式切换或演示模式')
      await page.selectOption('#settings-timezone', 'UTC')
      await page.fill('#settings-concurrency', '2')
      const [saveResponse] = await Promise.all([
        page.waitForResponse((response) => response.url() === `${base}/api/settings` && response.request().method() === 'PATCH'),
        page.getByRole('button', { name: '保存运行设置', exact: true }).click(),
      ])
      check(saveResponse.status() === 200, '保存设置返回 200')
      await page.waitForTimeout(300)
      const saved = await getJson('/api/settings')
      check(saved.timezone === 'UTC' && saved.maxConcurrency === 2, '时区与并发设置已生效')
      await shot('13-settings.png')
      await page.selectOption('#settings-timezone', 'Asia/Shanghai')
      await page.fill('#settings-concurrency', '1')
      await page.getByRole('button', { name: '保存运行设置', exact: true }).click()
      await page.waitForTimeout(300)
    })

    await step('移动端 390px：概览与账号页无横向溢出', async () => {
      await page.setViewportSize({ width: 390, height: 844 })
      for (const pathname of ['/', '/accounts']) {
        await page.goto(`${base}${pathname}`, { waitUntil: 'networkidle' })
        await page.locator('h1').first().waitFor()
        check(!(await hasHorizontalOverflow()), `${pathname} 在 390px 宽度无横向溢出`)
      }
      await page.goto(`${base}/`, { waitUntil: 'networkidle' })
      await shot('03-mobile-overview.png')
      await page.setViewportSize({ width: 1440, height: 1000 })
    })

    await step('修改密码 → 退出登录 → 旧密码失败 → 新密码登录', async () => {
      await page.goto(`${base}/settings`, { waitUntil: 'networkidle' })
      await page.fill('#settings-current-password', INITIAL_PASSWORD)
      await page.fill('#settings-new-password', NEW_PASSWORD)
      await page.fill('#settings-confirm-password', NEW_PASSWORD)
      const [passwordResponse] = await Promise.all([
        page.waitForResponse((response) => response.url() === `${base}/api/auth/password` && response.request().method() === 'POST'),
        page.getByRole('button', { name: '修改密码', exact: true }).click(),
      ])
      check(passwordResponse.status() === 200, 'POST /api/auth/password 返回 200')
      await page.waitForTimeout(400)
      check((await page.inputValue('#settings-current-password')) === '', '修改密码后表单清空')

      await page.locator('.user-menu-trigger').click()
      await page.locator('.user-pop').waitFor()
      const [logoutResponse] = await Promise.all([
        page.waitForResponse((response) => response.url() === `${base}/api/auth/logout` && response.request().method() === 'POST'),
        page.getByRole('menuitem', { name: /退出登录/ }).click(),
      ])
      check(logoutResponse.status() === 200, 'POST /api/auth/logout 返回 200')
      await page.waitForURL(`${base}/login`, { timeout: 15_000 })
      await page.locator('.auth-card h2').waitFor()
      check((await page.locator('.auth-card h2').innerText()) === '欢迎回来', '退出后回到登录页')
      check((await context.cookies()).length === 0, '退出后会话 Cookie 已清空')

      await page.fill('#auth-username', ADMIN_USER)
      await page.fill('#auth-password', INITIAL_PASSWORD)
      await page.getByRole('button', { name: '登录', exact: true }).click()
      await page.locator('.auth-card .callout').waitFor()
      check((await page.locator('.auth-card .callout').innerText()).includes('登录没有成功'), '旧密码登录显示失败提示')
      check(new URL(page.url()).pathname === '/login', '旧密码失败后仍停留在登录页')
      await page.waitForTimeout(250)

      await page.fill('#auth-password', NEW_PASSWORD)
      await Promise.all([
        page.waitForURL(`${base}/`),
        page.getByRole('button', { name: '登录', exact: true }).click(),
      ])
      await page.locator('.page-head h1').waitFor()
      await page.waitForFunction(
        (name) => document.querySelector('.page-head h1')?.textContent?.includes(name),
        ADMIN_USER,
      )
      check((await page.locator('.page-head h1').innerText()).includes(ADMIN_USER), '新密码登录成功并进入概览')
      check((await page.locator('.mode-banner').innerText()).includes('浏览器自动执行'), '重新登录后仍显示浏览器自动执行说明')
    })

    await step('最终检查：没有 console error、没有 5xx', async () => {
      check(consoleErrors.length === 0, `浏览器 console 没有未预期的错误（${consoleErrors.join(' | ') || '空'}）`)
      check(unexpectedResponses.length === 0, `没有 5xx 响应（${unexpectedResponses.join(' | ') || '空'}）`)
      if (badResponses.length) console.log(`  · 4xx 响应（含预期的旧密码 401）：${badResponses.join(' | ')}`)
    })

    const accounts = await getJson('/api/accounts')
    const allRuns = await getJson('/api/runs?limit=200')
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
    console.log('E2E 全部通过 ✓')
    console.log(`  账号=${accounts.length} · 运行=${allRuns.length} · 用时 ${((Date.now() - startedAt) / 1000).toFixed(1)}s`)
    console.log(`  首次运行 ID=${firstRunId} · 重试运行 ID=${retryRunId}`)
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  } catch (error) {
    failure = error
    console.error(`\n✗ E2E 失败：${error instanceof Error ? error.stack ?? error.message : String(error)}`)
    if (SHOT_DIR && page) {
      await page.screenshot({ path: path.join(SHOT_DIR, 'failure.png'), fullPage: true }).catch(() => {})
    }
  } finally {
    desktopServer.closeAllConnections?.()
    await new Promise((resolve) => desktopServer.close(() => resolve()))
    if (hookServer) {
      hookServer.closeAllConnections?.()
      await new Promise((resolve) => hookServer.close(() => resolve()))
    }
    if (browser) await browser.close().catch(() => {})
    await stopServer(server)
    await rm(dataDir, { recursive: true, force: true }).catch(() => {})
  }

  if (failure) process.exit(1)
}

await runE2E()
