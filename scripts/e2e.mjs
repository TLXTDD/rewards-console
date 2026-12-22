#!/usr/bin/env node
/**
 * Rewards Console — 生产构建上的浏览器端到端冒烟测试。
 *
 * 用法：
 *   pnpm build
 *   pnpm e2e
 *
 * 脚本会在空闲的回环端口上启动自己的服务端，使用全新的临时 DATA_DIR
 * 和很小的 DEMO_DELAY_MS。演示执行器不会发起任何外部网络请求；
 * 通知测试使用本机 HTTP listener 作为 Webhook 目标。
 *
 * 环境变量选项：
 *   E2E_BROWSER_PATH    Chromium/Chrome/Edge 可执行文件的绝对路径。
 *   E2E_HEADED=1        以可见窗口运行浏览器。
 *   E2E_SCREENSHOT_DIR  将关键步骤的整页截图保存到此目录。
 *   E2E_KEEP_DATA=1     测试结束后保留临时数据目录。
 */
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { access, mkdir, mkdtemp, rm } from 'node:fs/promises'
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
const TEMP_ACCOUNT_NAME = 'E2E 临时账号'
const TEMP_SCHEDULE_NAME = 'E2E 测试计划'
const WEBHOOK_NAME = 'E2E 本地 Webhook'
const DEMO_DELAY_MS = process.env.E2E_DEMO_DELAY_MS ?? '110'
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
  const server = spawn(process.execPath, [tsxCli, 'apps/server/src/index.ts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      DEMO_DELAY_MS,
      COOKIE_SECURE: 'false',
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
  const startedAt = Date.now()

  try {
    console.log(`Rewards Console 端到端测试 — ${base} · 数据目录=${dataDir}`)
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
        `无法启动浏览器。请安装 Playwright Chromium（pnpm exec playwright install chromium），或通过 E2E_BROWSER_PATH 指定 Chromium/Chrome/Edge。\n${error instanceof Error ? error.message : String(error)}`,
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
      if (message.type() === 'error') {
        const text = message.text()
        // 故意输错密码会在 Chromium 中产生一条 401 资源错误。
        if (/status of 401/.test(text)) return
        const source = message.location()?.url
        consoleErrors.push(source ? `${text} @ ${source}` : text)
      }
    }
    page.on('console', onConsole)
    page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`))
    const unexpectedResponses = []
    page.on('response', (response) => {
      if (response.status() >= 500) unexpectedResponses.push(`${response.status()} ${response.url()}`)
    })
    const badResponses = []
    page.on('response', (response) => {
      if (response.status() >= 400) {
        badResponses.push(`${response.status()} ${response.request().method()} ${response.url()}`)
      }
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

    const quickText = async (text, timeout = 15_000) => {
      await page.getByText(text, { exact: false }).first().waitFor({ timeout })
    }

    // ---------------------------------------------------------------------
    // 1. 首次初始化与空概览
    // ---------------------------------------------------------------------
    await step('首次启动：初始化管理员并看到空状态', async () => {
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
      check((await page.locator('.empty-hero').innerText()).includes('从第一个账号开始'), '空状态解释从第一个账号开始')
      check((await page.locator('.mode-banner').innerText()).includes('演示模式'), '全局演示模式横幅可见')
      await shot('01-empty-overview.png')
    })

    // ---------------------------------------------------------------------
    // 2. 载入演示数据并检查主要页面
    // ---------------------------------------------------------------------
    let seedAccounts = []
    await step('载入演示数据并验证概览', async () => {
      const [seedResponse] = await Promise.all([
        page.waitForResponse(
          (response) => response.url() === `${base}/api/demo/seed` && response.request().method() === 'POST',
        ),
        page.getByRole('button', { name: '载入演示数据', exact: true }).first().click(),
      ])
      check(seedResponse.status() === 200, 'POST /api/demo/seed 返回 200')
      const seedBody = await seedResponse.json()
      check(seedBody.seeded === true && seedBody.accounts === 3, '演示数据包含 3 个账号')
      await page.waitForFunction(() => document.body.innerText.includes('16,040'), null, { timeout: 15_000 })
      await page.locator('.today-row').first().waitFor()
      check((await page.locator('.today-row').count()) === 3, '今日账号进度显示 3 个账号')
      check((await page.locator('.stat-card').count()) === 4, '概览展示 4 张指标卡')
      check(await page.locator('.trend-svg').count() > 0, '概览展示积分走势 SVG')
      check((await page.locator('.nav-badge').innerText()).trim() === '1', '演示数据里有 1 个需要留意的账号')
      await shot('02-overview-demo.png')
    })

    await step('验证主要页面可打开且没有加载错误', async () => {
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
      }
      await page.goto(`${base}/tasks`, { waitUntil: 'networkidle' })
      check((await page.locator('.task-card').count()) === 5, '任务目录有 5 张任务卡')
      await shot('11-tasks-page.png')
      // 打开任务抽屉，再用底部按钮关闭。
      await page.locator('.task-card').filter({ hasText: '必应搜索打卡' }).getByRole('button', { name: '管理账号与配置' }).click()
      const drawer = page.locator('dialog.modal[open]')
      await drawer.waitFor()
      check((await drawer.innerText()).includes('陈一'), '任务配置抽屉列出演示账号')
      await drawer.getByRole('button', { name: '完成', exact: true }).click()
      await drawer.waitFor({ state: 'hidden' })
      await page.goto(`${base}/schedules`, { waitUntil: 'networkidle' })
      check((await page.locator('.schedule-card').count()) === 2, '计划页显示 2 个演示计划')
      await page.goto(`${base}/runs`, { waitUntil: 'networkidle' })
      check((await page.locator('.run-row').count()) >= 15, '运行记录包含演示历史')
      await page.goto(`${base}/points`, { waitUntil: 'networkidle' })
      check((await page.locator('.trend-svg').count()) > 0, '积分页展示趋势图')
      await page.goto(`${base}/notifications`, { waitUntil: 'networkidle' })
      check((await page.locator('.empty-state').innerText()).includes('还没有通知渠道'), '通知页显示空状态')
    })

    await step('移动端 390px：概览、抽屉导航与账号页无横向溢出', async () => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(`${base}/`, { waitUntil: 'networkidle' })
      await page.locator('.page-head h1').waitFor()
      check(!(await hasHorizontalOverflow()), '移动概览无横向溢出')
      check(await page.locator('.mobile-menu-btn').isVisible(), '移动端显示菜单按钮')
      await page.locator('.mobile-menu-btn').click()
      await page.locator('.sidebar.is-open').waitFor()
      check(await page.locator('.sidebar.is-open').isVisible(), '移动端侧栏抽屉可打开')
      await page.keyboard.press('Escape')
      await page.locator('.sidebar.is-open').waitFor({ state: 'detached' }).catch(() => {})
      check((await page.locator('.sidebar.is-open').count()) === 0, 'Escape 关闭移动端侧栏')
      await shot('03-mobile-overview.png')
      await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' })
      await page.locator('.account-row').first().waitFor()
      check(!(await hasHorizontalOverflow()), '移动账号页无横向溢出')
      await page.setViewportSize({ width: 1440, height: 1000 })
    })

    // ---------------------------------------------------------------------
    // 3. 连接 needs_human 演示账号，运行并观察 SSE，重试时跳过已完成项
    // ---------------------------------------------------------------------
    seedAccounts = await getJson('/api/accounts')
    const xiaoman = seedAccounts.find((account) => account.name === '小满')
    check(Boolean(xiaoman), '演示账号里有小满')
    check(xiaoman.sessionState === 'needs_human', '小满初始为 needs_human')
    let firstRunId = null
    let retryRunId = null

    await step('账号详情：连接小满并出现「立即运行」', async () => {
      await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' })
      const row = page.locator('.account-row').filter({ hasText: '小满' })
      await row.waitFor()
      await row.locator('.account-name-link').click()
      await page.waitForURL(new RegExp(`/accounts/${xiaoman.id}$`))
      await page.locator('.account-title-row h1').waitFor()
      check((await page.locator('.account-title-row h1').innerText()) === '小满', '进入小满账号详情')
      check((await page.locator('.account-title-row').innerText()).includes('需人工处理'), '连接前显示需人工处理')
      check((await page.locator('.page-stack').innerText()).includes('需要你处理后再继续'), '连接前给出人工处理提示')
      const [connectResponse] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/accounts/${xiaoman.id}/connect` && response.request().method() === 'POST',
        ),
        page.getByRole('button', { name: '连接账号', exact: true }).click(),
      ])
      check(connectResponse.status() === 200, 'POST /accounts/:id/connect 返回 200')
      await page.locator('.account-title-row .pill').filter({ hasText: '已连接' }).waitFor()
      await page.locator('.account-hero-actions').getByRole('button', { name: '立即运行', exact: true }).waitFor()
      check((await page.getByRole('button', { name: '连接账号', exact: true }).count()) === 0, '连接后不再显示连接按钮')
      await page.waitForTimeout(200)
      await shot('04-account-detail-connected.png')
    })

    await step('立即运行小满 → 实时 SSE 日志 → 成功并写入 5 个步骤', async () => {
      await page.locator('.account-hero-actions').getByRole('button', { name: '立即运行', exact: true }).click()
      const dialog = page.locator('dialog.modal[open]')
      await dialog.waitFor()
      await page.waitForTimeout(250)
      const checkedCards = dialog.locator('.check-card:has(input:checked)')
      check((await checkedCards.count()) === 1, '账号详情入口只预选 1 个已连接账号')
      check((await checkedCards.first().innerText()).includes('小满'), '预选的账号是小满')
      const [runResponse] = await Promise.all([
        page.waitForResponse((response) => response.url() === `${base}/api/runs` && response.request().method() === 'POST'),
        dialog.getByRole('button', { name: /^运行 1 个账号$/ }).click(),
      ])
      check(runResponse.status() === 201, 'POST /api/runs 返回 201')
      const createdRun = await runResponse.json()
      firstRunId = createdRun.id
      check(createdRun.status === 'queued' || createdRun.status === 'running', '新运行进入队列')
      await dialog.waitFor({ state: 'hidden', timeout: 10_000 })

      let streamResponse = null
      const onResponse = (response) => {
        if (response.url() === `${base}/api/runs/${firstRunId}/stream`) streamResponse = response
      }
      page.on('response', onResponse)
      await page.goto(`${base}/runs/${firstRunId}`, { waitUntil: 'domcontentloaded' })
      await page.locator('.run-hero h1').waitFor()
      check((await page.locator('.run-hero h1').innerText()).includes('小满'), '运行详情标题显示账号名')
      const initialBadge = await page.locator('.run-hero-badges').innerText()
      check(/运行中|排队中|已完成/.test(initialBadge), '运行详情显示状态徽标')
      await page.locator('.stream-state').filter({ hasText: '日志已结束' }).waitFor({ timeout: 30_000 })
      page.off('response', onResponse)
      check(Boolean(streamResponse), '打开详情时发起了 /stream SSE 请求')
      check(streamResponse.status() === 200, 'SSE 流返回 200')
      check((await page.locator('.step-item').count()) === 5, '步骤时间线显示 5 个任务')
      check((await page.locator('.log-line').count()) > 10, '运行日志终端通过 SSE 显示了日志')
      check((await page.locator('.step-item .step-number').count()) === 5, '步骤编号完整')
      const detail = await getJson(`/api/runs/${firstRunId}`)
      check(detail.run.status === 'succeeded', '运行最终状态为 succeeded')
      check(detail.steps.every((item) => item.status === 'success'), '5 个步骤全部 success')
      check(detail.run.summary.includes('+103'), '成功摘要显示 +103 演示积分')
      await page.waitForTimeout(200)
      await shot('05-run-detail-complete.png')
    })

    await step('再次运行：已完成的 5 个步骤全部跳过，不重复积分', async () => {
      const [retryResponse] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/runs/${firstRunId}/retry` && response.request().method() === 'POST',
        ),
        page.getByRole('button', { name: '再次运行', exact: true }).click(),
      ])
      check(retryResponse.status() === 201, 'POST /api/runs/:id/retry 返回 201')
      const retryRun = await retryResponse.json()
      retryRunId = retryRun.id
      check(retryRun.trigger === 'retry', '新运行 trigger 为 retry')
      await page.waitForURL(new RegExp(`/runs/${retryRunId}$`), { timeout: 15_000 })
      await page.locator('.run-hero h1').waitFor()
      await page.locator('.stream-state').filter({ hasText: '日志已结束' }).waitFor({ timeout: 20_000 })
      const retryDetail = await getJson(`/api/runs/${retryRunId}`)
      check(retryDetail.run.status === 'succeeded', '重试运行成功结束')
      check(retryDetail.steps.length === 5 && retryDetail.steps.every((item) => item.status === 'skipped'), '重试的 5 个步骤全部 skipped')
      check(retryDetail.run.summary.includes('跳过 5 项'), '重试摘要说明跳过 5 项')
      await page.getByText('今日已完成，跳过重复执行').first().waitFor()
      const xiaomanAfter = (await getJson('/api/accounts')).find((account) => account.id === xiaoman.id)
      check(xiaomanAfter.points === xiaoman.points + 103, '同一轮任务没有重复加积分')
    })

    // ---------------------------------------------------------------------
    // 4. 通过界面新增临时账号，并依次连接、编辑、配置
    // ---------------------------------------------------------------------
    let tempAccount = null
    await step('新增临时账号 → 模拟连接 → 编辑备注 → 修改任务配置', async () => {
      await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' })
      await page.getByRole('button', { name: '添加账号', exact: true }).click()
      let dialog = page.locator('dialog.modal[open]')
      await dialog.waitFor()
      await page.fill('#account-name', TEMP_ACCOUNT_NAME)
      await page.fill('#account-email', `e2e-${Date.now()}@example.com`)
      await page.fill('#account-notes', '由 E2E 流程创建，稍后会删除')
      const [createResponse] = await Promise.all([
        page.waitForResponse((response) => response.url() === `${base}/api/accounts` && response.request().method() === 'POST'),
        dialog.getByRole('button', { name: '创建账号', exact: true }).click(),
      ])
      check(createResponse.status() === 201, 'POST /api/accounts 返回 201')
      tempAccount = await createResponse.json()
      check(tempAccount.sessionState === 'unlinked', '新账号初始为待登录')
      await dialog.waitFor({ state: 'hidden' })
      let row = page.locator('.account-row').filter({ hasText: TEMP_ACCOUNT_NAME })
      await row.waitFor()
      check((await row.innerText()).includes('待登录'), '新账号出现在账号列表')
      const [connectResponse] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/accounts/${tempAccount.id}/connect` &&
            response.request().method() === 'POST',
        ),
        row.getByRole('button', { name: '连接', exact: true }).click(),
      ])
      check(connectResponse.status() === 200, '新账号模拟连接成功')
      await row.getByText('已连接', { exact: true }).waitFor()
      await row.locator('.account-name-link').click()
      await page.waitForURL(new RegExp(`/accounts/${tempAccount.id}$`))
      await page.locator('.account-title-row h1').waitFor()

      // 编辑备注
      await page.getByRole('button', { name: '编辑账号', exact: true }).click()
      dialog = page.locator('dialog.modal[open]')
      await dialog.waitFor()
      await page.waitForTimeout(150)
      check((await page.inputValue('#account-name')) === TEMP_ACCOUNT_NAME, '编辑账号回填账号名称')
      check((await page.inputValue('#account-password')) === '', '编辑账号时密码不回显')
      await page.fill('#account-notes', 'E2E 编辑后的备注')
      const [editResponse] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/accounts/${tempAccount.id}` && response.request().method() === 'PATCH',
        ),
        dialog.getByRole('button', { name: '保存修改', exact: true }).click(),
      ])
      check(editResponse.status() === 200, 'PATCH /api/accounts/:id 保存成功')
      await dialog.waitFor({ state: 'hidden' })
      await page.locator('.account-notes').filter({ hasText: 'E2E 编辑后的备注' }).waitFor()

      // 为该账号配置 rewards.search
      const searchCard = page.locator('.account-task-card').filter({ hasText: '必应搜索打卡' })
      const desktopInput = searchCard.locator('input[type=number]').first()
      await desktopInput.fill('5')
      const [configResponse] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/accounts/${tempAccount.id}/tasks/rewards.search` &&
            response.request().method() === 'PUT',
        ),
        searchCard.getByRole('button', { name: '保存配置', exact: true }).click(),
      ])
      check(configResponse.status() === 200, 'PUT 任务配置成功')
      check((await configResponse.json()).config.desktopCount === 5, '搜索次数保存为 5')

      // 关闭每日任务，再重新打开
      const dailyCard = page.locator('.account-task-card').filter({ hasText: '每日活动' })
      const dailySwitch = dailyCard.getByRole('switch')
      await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/accounts/${tempAccount.id}/tasks/rewards.daily` &&
            response.request().method() === 'PUT',
        ),
        dailySwitch.click(),
      ])
      await page.waitForTimeout(250)
      check((await dailyCard.getByRole('switch').getAttribute('aria-checked')) === 'false', '任务开关可停用')
      check((await dailyCard.getAttribute('class')).includes('is-off'), '停用任务卡片显示关闭状态')
      await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/accounts/${tempAccount.id}/tasks/rewards.daily` &&
            response.request().method() === 'PUT',
        ),
        dailyCard.getByRole('switch').click(),
      ])
      await page.waitForTimeout(250)
      check((await dailyCard.getByRole('switch').getAttribute('aria-checked')) === 'true', '任务开关可重新启用')
      await shot('06-account-detail-temp.png')
    })

    // ---------------------------------------------------------------------
    // 5. 通知渠道与本地 Webhook；触发计划 → 收到真实事件
    // ---------------------------------------------------------------------
    let tempChannelId = null
    let tempScheduleId = null
    await step('创建本地 Webhook 通知渠道并发送测试', async () => {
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
      const hookAddress = hookServer.address()
      const hookUrl = `http://127.0.0.1:${hookAddress.port}/e2e-hook`

      await page.goto(`${base}/notifications`, { waitUntil: 'networkidle' })
      await page.getByRole('button', { name: '添加通知渠道', exact: true }).click()
      let dialog = page.locator('dialog.modal[open]')
      await dialog.waitFor()
      await page.fill('#notification-name', WEBHOOK_NAME)
      await page.fill('#notification-field-url', hookUrl)
      // 保留默认的部分完成/失败/needs_human 选择，并勾选成功事件用于下面的通知检查。
      await dialog
        .locator('.event-choice')
        .filter({ hasText: '运行成功' })
        .locator('input[type=checkbox]')
        .check()
      const [createResponse] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/notifications` && response.request().method() === 'POST',
        ),
        dialog.getByRole('button', { name: '添加渠道', exact: true }).click(),
      ])
      check(createResponse.status() === 201, 'POST /api/notifications 返回 201')
      const channel = await createResponse.json()
      tempChannelId = channel.id
      check(Array.isArray(channel.configuredFields) && channel.configuredFields.includes('url'), '列表仅返回已配置字段名')
      check(!('config' in channel) && !('values' in channel), '通知配置值没有从 API 回传')
      await dialog.waitFor({ state: 'hidden' })
      let card = page.locator('.channel-card').filter({ hasText: WEBHOOK_NAME })
      await card.waitFor()
      check((await card.innerText()).includes('已配置 1 个字段'), '渠道卡片显示已配置字段数')
      const [testResponse] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/notifications/${tempChannelId}/test` &&
            response.request().method() === 'POST',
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
      check((await card.innerText()).includes('发送测试'), '测试后渠道仍可操作')
      await shot('07-notification-channel.png')
    })

    await step('新建计划 → 立即触发 → 运行成功 → 收到 run.succeeded 通知 → 清理', async () => {
      await page.goto(`${base}/schedules`, { waitUntil: 'networkidle' })
      await page.getByRole('button', { name: '新建计划', exact: true }).click()
      let dialog = page.locator('dialog.modal[open]')
      await dialog.waitFor()
      await page.fill('#schedule-name', TEMP_SCHEDULE_NAME)
      await page.selectOption('#schedule-preset', { label: '工作日 08:00' })
      await dialog.locator('.check-list.compact .check-card').filter({ hasText: TEMP_ACCOUNT_NAME }).locator('input').check()
      await dialog.locator('.task-choice').filter({ hasText: '会话体检' }).locator('input').check()
      const [createResponse] = await Promise.all([
        page.waitForResponse(
          (response) => response.url() === `${base}/api/schedules` && response.request().method() === 'POST',
        ),
        dialog.getByRole('button', { name: '创建计划', exact: true }).click(),
      ])
      check(createResponse.status() === 201, 'POST /api/schedules 返回 201')
      const schedule = await createResponse.json()
      tempScheduleId = schedule.id
      check(schedule.cronExpr === '0 8 * * 1-5', '计划保存所选 cron 预设')
      check(schedule.accountIds.length === 1 && schedule.accountIds[0] === tempAccount.id, '计划只选择临时账号')
      check(schedule.taskIds.length === 1 && schedule.taskIds[0] === 'session.check', '计划只执行会话体检')
      await dialog.waitFor({ state: 'hidden' })
      let card = page.locator('.schedule-card').filter({ hasText: TEMP_SCHEDULE_NAME })
      await card.waitFor()
      check((await card.innerText()).includes('工作日 08:00'), '计划卡片显示人类可读描述')
      await shot('08-schedule-card.png')

      const beforeRuns = await getJson('/api/runs?limit=200')
      const beforeIds = new Set(beforeRuns.map((run) => run.id))
      const [triggerResponse] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/schedules/${tempScheduleId}/trigger` &&
            response.request().method() === 'POST',
        ),
        card.getByRole('button', { name: '立即触发', exact: true }).click(),
      ])
      check(triggerResponse.status() === 200, 'POST /api/schedules/:id/trigger 返回 200')
      const triggerResult = await triggerResponse.json()
      check(triggerResult.queued === 1, '立即触发为临时账号排队 1 个运行')

      const scheduledRun = await poll(
        async () => {
          const runs = await getJson('/api/runs?limit=200')
          return runs.find(
            (run) =>
              !beforeIds.has(run.id) &&
              run.accountId === tempAccount.id &&
              run.trigger === 'schedule' &&
              run.taskIds.length === 1 &&
              run.taskIds[0] === 'session.check',
          )
        },
        '计划触发的新运行出现在 API 中',
        10_000,
      )
      const scheduledDetail = await poll(
        async () => {
          const detail = await getJson(`/api/runs/${scheduledRun.id}`)
          return detail.run.status !== 'queued' && detail.run.status !== 'running' ? detail : null
        },
        '计划触发的运行结束',
        25_000,
      )
      check(scheduledDetail.run.status === 'succeeded', '计划触发的运行成功结束')
      check(scheduledDetail.steps.length === 1 && scheduledDetail.steps[0].taskId === 'session.check', '计划运行只包含会话体检')

      const successHook = await poll(
        () =>
          receivedHooks
            .map((item) => JSON.parse(item.body))
            .find(
              (body) =>
                body.event === 'run.succeeded' &&
                typeof body.text === 'string' &&
                body.text.includes(TEMP_ACCOUNT_NAME),
            ),
        '本地 Webhook 收到 run.succeeded 事件',
        10_000,
      )
      check(successHook.title.includes(TEMP_ACCOUNT_NAME), '通知标题包含账号名')
      check(successHook.text.includes(scheduledRun.id), '通知正文包含运行 ID')

      // 先停用计划，再从界面删除。
      const [offResponse] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/schedules/${tempScheduleId}` &&
            response.request().method() === 'PATCH',
        ),
        card.getByRole('switch').click(),
      ])
      check(offResponse.status() === 200, 'PATCH /api/schedules/:id 可停用计划')
      await card.locator('.schedule-title-row .pill').filter({ hasText: '已停用' }).waitFor()
      await card.getByRole('button', { name: `删除计划 ${TEMP_SCHEDULE_NAME}` }).click()
      dialog = page.locator('dialog.modal[open]')
      await dialog.waitFor()
      const [deleteResponse] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/schedules/${tempScheduleId}` &&
            response.request().method() === 'DELETE',
        ),
        dialog.getByRole('button', { name: '删除计划', exact: true }).click(),
      ])
      check(deleteResponse.status() === 200, 'DELETE /api/schedules/:id 返回 200')
      await dialog.waitFor({ state: 'hidden' })
      await page.waitForFunction(
        (name) => ![...document.querySelectorAll('.schedule-card')].some((node) => node.textContent?.includes(name)),
        TEMP_SCHEDULE_NAME,
      )
      check((await page.locator('.schedule-card').count()) === 2, '删除后恢复为 2 个演示计划')

      // 从界面删除通知渠道。
      await page.goto(`${base}/notifications`, { waitUntil: 'networkidle' })
      card = page.locator('.channel-card').filter({ hasText: WEBHOOK_NAME })
      await card.waitFor()
      await card.getByRole('button', { name: `删除通知渠道 ${WEBHOOK_NAME}` }).click()
      dialog = page.locator('dialog.modal[open]')
      await dialog.waitFor()
      const [channelDelete] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/notifications/${tempChannelId}` &&
            response.request().method() === 'DELETE',
        ),
        dialog.getByRole('button', { name: '删除渠道', exact: true }).click(),
      ])
      check(channelDelete.status() === 200, 'DELETE /api/notifications/:id 返回 200')
      await dialog.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => !document.body.innerText.includes('E2E 本地 Webhook'))
      check((await page.locator('.empty-state').innerText()).includes('还没有通知渠道'), '删除渠道后恢复空状态')
    })

    // ---------------------------------------------------------------------
    // 6. 从账号详情页删除临时账号
    // ---------------------------------------------------------------------
    await step('删除临时账号（确认弹窗）并回到 3 个演示账号', async () => {
      await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' })
      const row = page.locator('.account-row').filter({ hasText: TEMP_ACCOUNT_NAME })
      await row.waitFor()
      await row.locator('.account-name-link').click()
      await page.waitForURL(new RegExp(`/accounts/${tempAccount.id}$`))
      await page.locator('.account-title-row h1').waitFor()
      await page.locator('.danger-card').getByRole('button', { name: '删除账号', exact: true }).click()
      const dialog = page.locator('dialog.modal[open]')
      await dialog.waitFor()
      check((await dialog.innerText()).includes('无法恢复'), '删除确认弹窗提示不可恢复')
      const [deleteResponse] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === `${base}/api/accounts/${tempAccount.id}` && response.request().method() === 'DELETE',
        ),
        dialog.getByRole('button', { name: '删除账号', exact: true }).click(),
      ])
      check(deleteResponse.status() === 200, 'DELETE /api/accounts/:id 返回 200')
      await page.waitForURL(`${base}/accounts`)
      await page.waitForFunction(
        (name) => !document.body.innerText.includes(name),
        TEMP_ACCOUNT_NAME,
      )
      const accounts = await getJson('/api/accounts')
      check(accounts.length === 3 && accounts.every((account) => account.name !== TEMP_ACCOUNT_NAME), '删除后只剩 3 个演示账号')
    })

    // ---------------------------------------------------------------------
    // 7. 设置：时区/并发、模式切换、密码、退出与重新登录
    // ---------------------------------------------------------------------
    await step('设置：保存时区与并发，并恢复原值', async () => {
      await page.goto(`${base}/settings`, { waitUntil: 'networkidle' })
      check((await page.inputValue('#settings-timezone')) === 'Asia/Shanghai', '初始时区为 Asia/Shanghai')
      check((await page.inputValue('#settings-concurrency')) === '1', '初始最大并发为 1')
      check(await page.getByRole('button', { name: '保存运行设置', exact: true }).isDisabled(), '未修改时保存按钮禁用')
      await page.selectOption('#settings-timezone', 'Asia/Tokyo')
      await page.fill('#settings-concurrency', '2')
      const [saveResponse] = await Promise.all([
        page.waitForResponse(
          (response) => response.url() === `${base}/api/settings` && response.request().method() === 'PATCH',
        ),
        page.getByRole('button', { name: '保存运行设置', exact: true }).click(),
      ])
      check(saveResponse.status() === 200, 'PATCH /api/settings 保存时区与并发成功')
      const saved = await saveResponse.json()
      check(saved.timezone === 'Asia/Tokyo' && saved.maxConcurrency === 2, '响应包含新的时区与并发')
      await page.reload({ waitUntil: 'networkidle' })
      check((await page.inputValue('#settings-timezone')) === 'Asia/Tokyo', '刷新后时区保持 Asia/Tokyo')
      check((await page.inputValue('#settings-concurrency')) === '2', '刷新后并发保持 2')
      await page.selectOption('#settings-timezone', 'Asia/Shanghai')
      await page.fill('#settings-concurrency', '1')
      await Promise.all([
        page.waitForResponse(
          (response) => response.url() === `${base}/api/settings` && response.request().method() === 'PATCH',
        ),
        page.getByRole('button', { name: '保存运行设置', exact: true }).click(),
      ])
      await page.waitForTimeout(300)
      await page.reload({ waitUntil: 'networkidle' })
      check((await page.inputValue('#settings-timezone')) === 'Asia/Shanghai', '恢复 Asia/Shanghai')
      check((await page.inputValue('#settings-concurrency')) === '1', '恢复最大并发 1')
    })

    await step('设置：切换到真实模式（重置会话）再切回演示模式', async () => {
      await page.locator('.mode-option').filter({ hasText: '真实模式' }).getByRole('button', { name: '切换到真实模式', exact: true }).click()
      let dialog = page.locator('dialog.modal[open]')
      await dialog.waitFor()
      check((await dialog.innerText()).includes('所有账号的会话状态会重置'), '真实模式确认说明会重置会话')
      check((await dialog.innerText()).includes('账号风险'), '真实模式确认说明包含账号风险')
      const [toLiveResponse] = await Promise.all([
        page.waitForResponse(
          (response) => response.url() === `${base}/api/settings` && response.request().method() === 'PATCH',
        ),
        dialog.getByRole('button', { name: '切换并重置会话', exact: true }).click(),
      ])
      check(toLiveResponse.status() === 200 && (await toLiveResponse.json()).mode === 'live', '成功切换到 live')
      await dialog.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => document.body.innerText.includes('当前：真实模式'), null, { timeout: 10_000 })
      check((await page.locator('.mode-chip').innerText()).includes('真实模式'), '顶栏显示真实模式')
      check((await page.locator('.mode-banner').innerText()).includes('实验性'), '真实模式横幅标明实验性')
      const liveAccounts = await getJson('/api/accounts')
      check(liveAccounts.length === 3 && liveAccounts.every((account) => account.sessionState === 'unlinked'), '切换真实模式会重置所有账号会话')
      await shot('09-live-mode-settings.png')

      await page.locator('.mode-option').filter({ hasText: '演示模式' }).getByRole('button', { name: '切换到演示模式', exact: true }).click()
      dialog = page.locator('dialog.modal[open]')
      await dialog.waitFor()
      const [toDemoResponse] = await Promise.all([
        page.waitForResponse(
          (response) => response.url() === `${base}/api/settings` && response.request().method() === 'PATCH',
        ),
        dialog.getByRole('button', { name: '切换到演示模式', exact: true }).click(),
      ])
      check(toDemoResponse.status() === 200 && (await toDemoResponse.json()).mode === 'demo', '成功切回 demo')
      await dialog.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => document.body.innerText.includes('当前：演示模式'), null, { timeout: 10_000 })
      check((await page.locator('.mode-chip').innerText()).includes('演示模式'), '顶栏恢复演示模式')
      const demoAccounts = await getJson('/api/accounts')
      check(demoAccounts.every((account) => account.sessionState === 'unlinked'), '切换演示模式后需要重新连接')
    })

    await step('修改密码 → 退出登录 → 旧密码失败 → 新密码登录', async () => {
      await page.goto(`${base}/settings`, { waitUntil: 'networkidle' })
      await page.fill('#settings-current-password', INITIAL_PASSWORD)
      await page.fill('#settings-new-password', NEW_PASSWORD)
      await page.fill('#settings-confirm-password', NEW_PASSWORD)
      const [passwordResponse] = await Promise.all([
        page.waitForResponse(
          (response) => response.url() === `${base}/api/auth/password` && response.request().method() === 'POST',
        ),
        page.getByRole('button', { name: '修改密码', exact: true }).click(),
      ])
      check(passwordResponse.status() === 200, 'POST /api/auth/password 返回 200')
      await page.waitForTimeout(400)
      check((await page.inputValue('#settings-current-password')) === '', '修改密码后表单清空')

      await page.locator('.user-menu-trigger').click()
      await page.locator('.user-pop').waitFor()
      check((await page.locator('.user-pop').innerText()).includes('退出登录'), '用户菜单显示退出登录')
      const [logoutResponse] = await Promise.all([
        page.waitForResponse(
          (response) => response.url() === `${base}/api/auth/logout` && response.request().method() === 'POST',
        ),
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
      check((await page.locator('.mode-banner').innerText()).includes('演示模式'), '重新登录后仍为演示模式')
      await shot('10-after-relogin-overview.png')
    })

    // ---------------------------------------------------------------------
    // 最终检查
    // ---------------------------------------------------------------------
    await step('最终检查：没有 console error、没有页面级 JS 异常', async () => {
      check(consoleErrors.length === 0, `浏览器 console 没有未预期的错误（${consoleErrors.join(' | ') || '空'}）`)
      check(unexpectedResponses.length === 0, `没有 5xx 响应（${unexpectedResponses.join(' | ') || '空'}）`)
      if (badResponses.length) console.log(`  · 4xx 响应（含预期的旧密码 401）：${badResponses.join(' | ')}`)
    })

    const settings = await getJson('/api/settings')
    const allRuns = await getJson('/api/runs?limit=200')
    const accounts = await getJson('/api/accounts')
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
    console.log('E2E 全部通过 ✓')
    console.log(`  模式=${settings.mode} · 账号=${accounts.length} · 运行=${allRuns.length} · 用时 ${((Date.now() - startedAt) / 1000).toFixed(1)}s`)
    console.log(`  首次运行 ID=${firstRunId} · 重试运行 ID=${retryRunId}`)
    console.log(`  临时账号已清理=${accounts.every((account) => account.name !== TEMP_ACCOUNT_NAME)}`)
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  } catch (error) {
    failure = error
    console.error('\nE2E 失败：', error instanceof Error ? error.stack ?? error.message : error)
    try {
      if (page && !page.isClosed()) {
        const failureDir = path.join(ROOT, 'test-results')
        await mkdir(failureDir, { recursive: true })
        const failureShot = path.join(failureDir, 'e2e-failure.png')
        await page.screenshot({ path: failureShot, fullPage: true })
        console.error(`失败截图：${failureShot}`)
        console.error(`当前页面：${page.url()}`)
        const body = await page.locator('body').innerText().catch(() => '')
        console.error('页面摘要：' + body.replace(/\n+/g, ' | ').slice(0, 1500))
      }
    } catch {
      // 仅尽力而为
    }
    if (serverState.logs.length) {
      console.error('\n最近的服务端日志：\n' + serverState.logs.slice(-35).join('\n'))
    }
  } finally {
    try {
      await browser?.close()
    } catch {
      // 忽略清理错误
    }
    try {
      if (hookServer) await new Promise((resolve) => hookServer.close(resolve))
    } catch {
      // 忽略清理错误
    }
    await stopServer(server)
    if (process.env.E2E_KEEP_DATA === '1') {
      console.log(`临时数据保留在：${dataDir}`)
    } else {
      await rm(dataDir, { recursive: true, force: true }).catch(() => {})
    }
  }

  if (failure) process.exit(1)
}

runE2E().catch((error) => {
  console.error('E2E 未启动：', error instanceof Error ? error.message : error)
  process.exit(1)
})
