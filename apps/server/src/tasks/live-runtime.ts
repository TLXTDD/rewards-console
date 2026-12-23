import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import type { BrowserContext, Locator, Page } from 'playwright'
import type { AccountDto } from '@rewards-console/contracts'
import { AppError, errorMessage } from '../lib/errors'
import type { AccountsService } from '../services/accounts'
import type { TaskContext, TaskDefinition, TaskResult } from './types'

const REWARDS_HOME = 'https://rewards.bing.com/'
const REWARDS_EARN = 'https://rewards.bing.com/earn'
const DASHBOARD_API = 'https://rewards.bing.com/api/getuserinfo'

/** Microsoft 登录页的「其他登录方法」入口（GitHub 联合登录提示页）。 */
export const OTHER_SIGN_IN_METHODS_PATTERN =
  /^(?:其他登录方法|其他登入方法|其他登录方式|其他登入方式|其他登錄方式|使用其他方式登录|使用其他方式登入|使用另一种方式登录|Use another sign-in method|Use another sign in method|Other sign-in options|Other sign in options|Sign in another way|Try another way to sign in)$/i

/** 「其他登录方法」列表里的密码登录选项，避免误点「使用 GitHub 登录」等入口。 */
export const PASSWORD_SIGN_IN_METHOD_PATTERN =
  /^(?:使用密码|使用密碼|使用你的密码|使用你的密碼|Use your password|Use password|Use your Microsoft account password|Sign in with a password|Sign in with password|Use a password)$/i

const PASSWORD_INPUT_SELECTOR = '#passwordEntry, input[name="passwd"], input[type="password"]'

async function findVisibleAction(page: Page, name: RegExp): Promise<Locator | null> {
  const candidates = page
    .getByRole('button', { name })
    .or(page.getByRole('link', { name }))
    .or(page.getByText(name, { exact: true }))
  const count = await candidates.count().catch(() => 0)
  for (let index = 0; index < count; index += 1) {
    const candidate = candidates.nth(index)
    if (await candidate.isVisible().catch(() => false)) return candidate
  }
  return null
}

/**
 * 等到密码输入框出现；如果 Microsoft 把账号导向 GitHub 联合登录提示页，
 * 依次选择「其他登录方法」→「使用密码」，回到普通的密码登录。
 * 找不到入口或超时会抛出，由调用方保留窗口交给用户手动处理；不尝试绕过验证。
 */
export async function advanceLoginToPasswordEntry(
  page: Page,
  options: { timeoutMs?: number; log?: (message: string) => void } = {},
): Promise<void> {
  const deadline = Date.now() + (options.timeoutMs ?? 20_000)
  const passwordInput = page.locator(PASSWORD_INPUT_SELECTOR).first()
  let openedOtherMethods = false
  let selectedPasswordMethod = false
  while (Date.now() < deadline) {
    if (await passwordInput.isVisible().catch(() => false)) return

    if (!selectedPasswordMethod) {
      const passwordMethod = await findVisibleAction(page, PASSWORD_SIGN_IN_METHOD_PATTERN)
      if (passwordMethod) {
        const clicked = await passwordMethod
          .click({ timeout: 3_000 })
          .then(() => true)
          .catch(() => false)
        if (clicked) {
          selectedPasswordMethod = true
          options.log?.('检测到其他登录方式页面，已选择「使用密码」')
          await page.waitForTimeout(400)
          continue
        }
      }
    }

    // 密码页本身也带「其他登录方法」链接；只有页面里还没有密码输入框时才去点它，
    // 避免密码框正在加载的瞬间被误跳回方式选择页。
    const hasPasswordField = (await passwordInput.count().catch(() => 0)) > 0
    if (!openedOtherMethods && !hasPasswordField) {
      const otherMethods = await findVisibleAction(page, OTHER_SIGN_IN_METHODS_PATTERN)
      if (otherMethods) {
        const clicked = await otherMethods
          .click({ timeout: 3_000 })
          .then(() => true)
          .catch(() => false)
        if (clicked) {
          openedOtherMethods = true
          options.log?.('检测到 GitHub 联合登录页，已展开「其他登录方法」')
          await page.waitForTimeout(400)
          continue
        }
      }
    }

    await page.waitForTimeout(300)
  }
  await passwordInput.waitFor({ state: 'visible', timeout: 2_000 })
}

const SEARCH_TOPICS = [
  '今日天气',
  '秋季旅行灵感',
  '健康早餐推荐',
  '城市骑行路线',
  '一周阅读清单',
  '海边摄影技巧',
  '家庭绿植养护',
  '周末去哪玩',
  '简单晚餐食谱',
  '如何提高专注力',
  '新电影推荐',
  '跑步入门计划',
  '咖啡豆保存方法',
  '家居收纳技巧',
  '故宫历史故事',
  '中国航天最新进展',
  '节气与养生',
  '英语学习习惯',
  '徒步装备清单',
  '古典音乐入门',
  '睡眠质量提升',
  '志愿活动机会',
  '数据安全小知识',
  '城市博物馆推荐',
  '摄影构图基础',
  '常见交通规则',
  '时间管理方法',
  '冰箱清洁指南',
  '儿童绘本推荐',
  '电动汽车科普',
]

export interface LiveRunSession {
  executeTask(definition: TaskDefinition, ctx: TaskContext): Promise<TaskResult>
  close(): Promise<void>
}

export interface LiveRuntime {
  createSession(account: AccountDto, runId: string): Promise<LiveRunSession>
  /** 在运行本服务的机器上打开有头浏览器；浏览器启动后即 resolve。 */
  startLogin(account: AccountDto): Promise<string>
  cleanupProfile(accountId: string): Promise<void>
  close(): Promise<void>
}

interface UserInfoLike {
  dashboard?: { userStatus?: { availablePoints?: unknown } }
  response?: { userStatus?: { availablePoints?: unknown } }
  userStatus?: { availablePoints?: unknown }
  availablePoints?: unknown
}

function extractAvailablePoints(data: unknown): number | null {
  if (!data || typeof data !== 'object') return null
  const info = data as UserInfoLike
  const candidate =
    info.dashboard?.userStatus?.availablePoints ??
    info.response?.userStatus?.availablePoints ??
    info.userStatus?.availablePoints ??
    info.availablePoints
  if (candidate === undefined || candidate === null) return null
  const value = Number(candidate)
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : null
}

const POINTS_TEXT_PATTERNS = [
  /可用积分\s*[:：]?\s*([0-9][0-9,]*)/,
  /可用點數\s*[:：]?\s*([0-9][0-9,]*)/,
  /Available points\s*[:：]?\s*([0-9][0-9,]*)/i,
]

/**
 * 从 Rewards 面板可见文本中读取可用积分。
 * 2026-12 起新版面板改为 Next.js 服务端渲染，旧的 `/api/getuserinfo` 接口会重定向到登录页；
 * 因此优先解析页面上的「可用积分 / Available points」标签及其后的数字。
 */
export function parseAvailablePointsFromText(text: string): number | null {
  if (!text) return null
  for (const pattern of POINTS_TEXT_PATTERNS) {
    const match = text.match(pattern)
    if (!match?.[1]) continue
    const value = Number(match[1].replace(/,/g, ''))
    if (Number.isFinite(value) && value >= 0) return Math.round(value)
  }
  return null
}

export interface RewardsProgressPart {
  done: number
  total: number
}

export interface RewardsProgress {
  search?: RewardsProgressPart
  daily?: RewardsProgressPart
  mobile?: RewardsProgressPart
  dailyTasks?: RewardsProgressPart
}

function readProgressPart(text: string, anchor: string, label: string): RewardsProgressPart | undefined {
  const anchorIndex = text.indexOf(anchor)
  const scope = anchorIndex >= 0 ? text.slice(anchorIndex, anchorIndex + 1200) : text
  const pattern = new RegExp(`${label}\\s*[:：]\\s*(\\d+)\\s*/\\s*(\\d+)`)
  const match = scope.match(pattern) ?? text.match(pattern)
  if (!match) return undefined
  const done = Number(match[1])
  const total = Number(match[2])
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return undefined
  return { done, total }
}

/**
 * 解析新版 Rewards「积分赚取 / 连续打卡任务」页面的进度文本：
 * 「必应搜索连续打卡 … 搜索: 1/1」「每日连续打卡活动 … 活动: 0/3」「必应应用连续打卡 … 签到: 0/1」。
 * 活动区块在页面上以中文标签显示；找不到对应区块时退回全文匹配。
 */
export function parseRewardsProgress(text: string): RewardsProgress {
  if (!text) return {}
  const progress: RewardsProgress = {}
  const search = readProgressPart(text, '必应搜索连续打卡', '搜索')
  const daily = readProgressPart(text, '每日连续打卡活动', '活动')
  const mobile = readProgressPart(text, '必应应用连续打卡', '签到')
  if (search) progress.search = search
  if (daily) progress.daily = daily
  if (mobile) progress.mobile = mobile
  const dailyTasksMatch = text.match(/日常任务\s*[:：]?\s*(\d+)\s*\/\s*(\d+)/)
  if (dailyTasksMatch) {
    const done = Number(dailyTasksMatch[1])
    const total = Number(dailyTasksMatch[2])
    if (Number.isFinite(done) && Number.isFinite(total) && total >= 0) progress.dailyTasks = { done, total }
  }
  return progress
}

interface EarnState {
  progress: RewardsProgress
  points: number | null
  text: string
}

interface DailyCardInfo {
  index: number
  completed: boolean
  text: string
}

interface DailyOutcome {
  cardsBefore: number
  completedBefore: number
  clicked: number
  cardsAfter: number
  completedAfter: number
}

function maskAccountLabel(account: AccountDto): string {
  if (account.email.includes('@')) {
    const [local = '', domain = ''] = account.email.split('@')
    return `${local.slice(0, 1)}***@${domain}`
  }
  return account.name
}

function looksLikeLoginUrl(url: string): boolean {
  return /login\.(live|microsoftonline|microsoft)\.com|\/auth\/signin|\/oauth20_authorize|\/signin\b/i.test(url)
}

function launchHint(message: string, remote: boolean): string {
  if (/Executable doesn't exist|browserType\.launch|playwright.*install/i.test(message)) {
    return remote
      ? `${message}。请重新构建内置 Chromium 的镜像：docker compose up -d --build；如仍失败，请查看容器日志。`
      : `${message}。可尝试运行：pnpm --filter @rewards-console/server exec playwright install chromium`
  }
  if (remote && /Missing X server|DISPLAY|Xvfb|X11/i.test(message)) {
    return `${message}。请确认容器内的虚拟桌面（Xvfb/noVNC）已启动：docker compose logs rewards-console`
  }
  return message
}

export interface PlaywrightLiveRuntimeOptions {
  dataDir: string
  accounts: AccountsService
  /** 默认 true（任务运行无头）。需要登录窗口时去本机操作，该窗口始终有头。 */
  headless?: boolean
  /** 容器/远程部署的 noVNC 桌面地址；提供后，登录提示会引导用户到该远程桌面操作。 */
  desktopUrl?: string | null
}

export class PlaywrightLiveRuntime implements LiveRuntime {
  private readonly profileRoot: string
  private readonly headless: boolean
  private readonly desktopUrl: string | null
  private readonly chromiumArgs: string[]
  private readonly autoLoginEnabled: boolean
  private readonly contexts = new Set<BrowserContext>()
  private readonly loginWatchers = new Set<string>()
  private closing = false

  constructor(private readonly opts: PlaywrightLiveRuntimeOptions) {
    this.profileRoot = path.join(opts.dataDir, 'profiles')
    this.headless = opts.headless ?? process.env.LIVE_HEADLESS !== 'false'
    this.desktopUrl = opts.desktopUrl?.trim() || null
    this.autoLoginEnabled = process.env.LIVE_AUTO_LOGIN !== 'false'
    const rawArgs = process.env.LIVE_CHROMIUM_ARGS
    this.chromiumArgs =
      rawArgs === undefined
        ? this.desktopUrl
          ? ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
          : []
        : rawArgs
            .trim()
            .split(/\s+/)
            .filter(Boolean)
  }

  private async launch(account: AccountDto, headless: boolean): Promise<BrowserContext> {
    const profileDir = path.join(this.profileRoot, account.id)
    await fs.promises.mkdir(profileDir, { recursive: true })
    try {
      return await chromium.launchPersistentContext(profileDir, {
        headless,
        locale: account.locale || 'zh-CN',
        timezoneId: account.timezone || 'Asia/Shanghai',
        viewport: { width: 1440, height: 900 },
        acceptDownloads: false,
        ...(this.chromiumArgs.length > 0 ? { args: this.chromiumArgs } : {}),
      })
    } catch (error) {
      throw new AppError(
        502,
        'LIVE_BROWSER_UNAVAILABLE',
        `无法启动 Chromium：${launchHint(errorMessage(error), Boolean(this.desktopUrl))}`,
      )
    }
  }

  async createSession(account: AccountDto, runId: string): Promise<LiveRunSession> {
    if (this.closing) throw new Error('浏览器运行器正在关闭')
    if (this.loginWatchers.has(account.id)) {
      throw new Error('这个账号的登录窗口还开着，请先完成登录或关闭登录窗口')
    }
    const context = await this.launch(account, this.headless)
    this.contexts.add(context)
    context.on('close', () => this.contexts.delete(context))
    const page = context.pages()[0] ?? (await context.newPage())
    return new PlaywrightLiveSession(context, page, this, account, runId)
  }

  releaseContext(context: BrowserContext): void {
    this.contexts.delete(context)
  }

  /**
   * 打开有头浏览器完成登录。若账号保存了密码且未禁用自动登录，会尝试自动填写
   * Microsoft 登录表单；验证码、二次验证或自动填写失败时由用户在窗口中手动完成。
   * 一个轻量轮询会等待可读取的 Rewards 面板出现，随后在数据库中把账号标记为已连接。
   */
  async startLogin(account: AccountDto): Promise<string> {
    if (this.closing) throw new AppError(503, 'LIVE_RUNTIME_CLOSING', '服务正在关闭')
    if (this.loginWatchers.has(account.id)) {
      return this.desktopUrl
        ? '这个账号的登录窗口已经打开，请在远程桌面中完成登录。'
        : '这个账号的登录窗口已经打开，请在弹出的浏览器里完成登录。'
    }
    this.loginWatchers.add(account.id)
    let context: BrowserContext
    try {
      context = await this.launch(account, false)
    } catch (error) {
      this.loginWatchers.delete(account.id)
      throw error
    }
    this.contexts.add(context)
    context.on('close', () => this.contexts.delete(context))

    let savedPassword: string | undefined
    if (this.autoLoginEnabled && account.hasPassword) {
      try {
        savedPassword = this.opts.accounts.getSecrets(account.id).password
      } catch (error) {
        console.warn(`[浏览器] 读取账号 ${maskAccountLabel(account)} 的保存密码失败：${errorMessage(error)}`)
      }
    }
    const willAutoLogin = Boolean(savedPassword)
    console.info(
      `[浏览器] 已打开登录窗口：${maskAccountLabel(account)}（${willAutoLogin ? '将尝试使用已保存的密码自动登录' : '等待手动登录'}）`,
    )

    try {
      const page = context.pages()[0] ?? (await context.newPage())
      void page
        .goto(REWARDS_HOME, { waitUntil: 'domcontentloaded', timeout: 60_000 })
        .then(async () => {
          if (willAutoLogin && savedPassword) {
            await this.attemptAutoLogin(account, page, savedPassword)
          }
        })
        .catch(() => {})
      void this.watchLogin(account, context, page).finally(() => {
        this.loginWatchers.delete(account.id)
        this.contexts.delete(context)
      })
    } catch (error) {
      this.loginWatchers.delete(account.id)
      await context.close().catch(() => {})
      throw error
    }
    const autoHint = willAutoLogin
      ? '已保存密码，会自动尝试登录；如出现验证码或二次验证请在窗口中手动完成'
      : '请在 Chromium 窗口中完成 Microsoft 登录'
    return this.desktopUrl
      ? `登录窗口已在远程桌面中打开；${autoHint}。登录成功后账号会自动变为已连接。`
      : `本机浏览器已打开；${autoHint}。登录成功后账号会自动变为已连接。`
  }

  private async clickSubmit(page: Page): Promise<boolean> {
    for (const selector of ['#idSIButton9', 'button[type="submit"]', 'input[type="submit"]']) {
      const candidates = page.locator(selector)
      const count = await candidates.count().catch(() => 0)
      for (let index = 0; index < count; index += 1) {
        const candidate = candidates.nth(index)
        if (await candidate.isVisible().catch(() => false)) {
          await candidate.click().catch(() => {})
          return true
        }
      }
    }
    const named = page.getByRole('button', { name: /^(下一步|Next|登录|Sign in|是|Yes)$/i }).first()
    if (await named.isVisible().catch(() => false)) {
      await named.click().catch(() => {})
      return true
    }
    return false
  }

  /**
   * 使用账号里保存的密码尝试走完 Microsoft 登录表单。
   * 任何一步找不到元素、超时或遇到验证码/二次验证时都会安静停止，把浏览器留给用户手动处理；
   * 不尝试绕过验证码、指纹或风控。
   */
  private async attemptAutoLogin(account: AccountDto, page: Page, password: string): Promise<void> {
    const label = maskAccountLabel(account)
    const log = (message: string): void => console.info(`[浏览器] 自动登录 ${label}：${message}`)
    try {
      await page.waitForTimeout(1200)
      if (!looksLikeLoginUrl(page.url())) {
        // 已登录（profile 里仍有有效会话）或公开首页：前者无需再填密码，后者先点「登录」。
        if (page.url().includes('/dashboard') || (await this.readPagePoints(page)) !== null) return
        let clicked = false
        for (const role of ['link', 'button'] as const) {
          const candidates = page.getByRole(role, { name: /^(登录|登入|Sign in)$/i })
          const count = await candidates.count().catch(() => 0)
          for (let index = 0; index < count; index += 1) {
            const candidate = candidates.nth(index)
            if (await candidate.isVisible().catch(() => false)) {
              await candidate.click().catch(() => {})
              clicked = true
              break
            }
          }
          if (clicked) break
        }
        if (!clicked) {
          log('未找到登录入口，等待手动登录')
          return
        }
      }

      const emailInput = page.locator('#usernameEntry, input[name="loginfmt"], input[type="email"]').first()
      await emailInput.waitFor({ state: 'visible', timeout: 20_000 })
      await emailInput.fill(account.email)
      await this.clickSubmit(page)
      log('已填写账号邮箱，等待密码输入框')

      await advanceLoginToPasswordEntry(page, { log })
      const passwordInput = page.locator(PASSWORD_INPUT_SELECTOR).first()
      await passwordInput.waitFor({ state: 'visible', timeout: 3_000 })
      await passwordInput.fill(password)
      await this.clickSubmit(page)
      log('已用保存的密码提交登录；如出现验证码或二次验证，请在远程桌面中手动完成')

      // 若出现「保持登录状态？」提示，尝试选择「是」，方便下次复用浏览器会话。
      const staySignedIn = page.getByRole('button', { name: /^(是|Yes)$/i }).first()
      try {
        await staySignedIn.waitFor({ state: 'visible', timeout: 6_000 })
        await staySignedIn.click().catch(() => {})
      } catch {
        // 没有该提示或页面已经跳转，属正常情况。
      }
    } catch (error) {
      if (!page.isClosed() && !this.closing) {
        log(
          `自动填写未完成：${errorMessage(error).replace(/\s+/g, ' ').slice(0, 200)}。浏览器窗口保持打开，可继续手动登录`,
        )
      }
    }
  }

  private async watchLogin(account: AccountDto, context: BrowserContext, page: Page): Promise<void> {
    let closed = false
    context.on('close', () => {
      closed = true
    })
    const deadline = Date.now() + 10 * 60 * 1000
    while (!closed && !this.closing && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 2000))
      if (closed) break
      let points: number | null = null
      try {
        if (looksLikeLoginUrl(page.url())) continue
        points = await this.readAvailablePoints(page, context)
      } catch {
        continue
      }
      if (points === null) continue
      try {
        this.opts.accounts.updatePoints(account.id, points, Math.max(account.lifetimePoints, points))
        this.opts.accounts.setSessionState(
          account.id,
          'connected',
          `${this.desktopUrl ? '远程桌面 Chromium' : 'Chromium 浏览器'}登录成功，当前可用积分 ${points}`,
          { checkedNow: true },
        )
        console.info(`[浏览器] 账号 ${maskAccountLabel(account)} 登录成功，可用积分 ${points}`)
        await context.close().catch(() => {})
        return
      } catch (error) {
        console.warn(`[浏览器] 账号 ${maskAccountLabel(account)} 登录成功但写入状态失败：${errorMessage(error)}`)
        await context.close().catch(() => {})
        return
      }
    }
    if (!closed && !this.closing) {
      console.info(`[浏览器] 账号 ${maskAccountLabel(account)} 的登录等待结束（约 10 分钟未检测到登录），关闭登录窗口`)
      await context.close().catch(() => {})
    }
  }

  private async readPagePoints(page: Page): Promise<number | null> {
    if (looksLikeLoginUrl(page.url())) return null
    const text = await page.locator('body').innerText({ timeout: 3000 }).catch(() => '')
    return parseAvailablePointsFromText(text)
  }

  /** 优先读取当前 Rewards 面板 DOM；仅当页面已是 dashboard 但 DOM 解析失败时才回退旧 API。 */
  async readAvailablePoints(page: Page, context: BrowserContext): Promise<number | null> {
    const fromPage = await this.readPagePoints(page)
    if (fromPage !== null) return fromPage
    if (!page.url().includes('/dashboard')) return null
    try {
      return await this.fetchAvailablePoints(context)
    } catch {
      return null
    }
  }

  async cleanupProfile(accountId: string): Promise<void> {
    const dir = path.join(this.profileRoot, accountId)
    try {
      await fs.promises.rm(dir, { recursive: true, force: true })
    } catch {
    // 清理浏览器 profile 只是尽力而为，绝不能阻塞账号删除。
    }
  }

  async close(): Promise<void> {
    this.closing = true
    const all = [...this.contexts]
    await Promise.allSettled(all.map((context) => context.close()))
    this.contexts.clear()
    this.loginWatchers.clear()
  }

  async fetchAvailablePoints(context: BrowserContext): Promise<number | null> {
    const response = await context.request.get(DASHBOARD_API, {
      timeout: 30_000,
      headers: {
        accept: 'application/json',
        referer: REWARDS_HOME,
        origin: 'https://rewards.bing.com',
      },
    })
    if (!response.ok()) return null
    try {
      return extractAvailablePoints(await response.json())
    } catch {
      return null
    }
  }
}

class PlaywrightLiveSession implements LiveRunSession {
  private verified = false
  private availablePoints: number | null = null

  constructor(
    private readonly context: BrowserContext,
    private readonly page: Page,
    private readonly runtime: PlaywrightLiveRuntime,
    private readonly account: AccountDto,
    private readonly runId: string,
  ) {}

  private async refreshPoints(): Promise<number | null> {
    try {
      const points = await this.runtime.readAvailablePoints(this.page, this.context)
      this.availablePoints = points
      return points
    } catch {
      return null
    }
  }

  private async ensureReady(ctx: TaskContext): Promise<TaskResult | null> {
    if (this.verified) return null
    ctx.log('info', '打开 Microsoft Rewards，检查浏览器会话…')
    try {
      await this.page.goto(REWARDS_HOME, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    } catch (error) {
      return {
        status: 'failed',
        code: 'LIVE_NAVIGATION_FAILED',
        message: `无法打开 Microsoft Rewards：${errorMessage(error)}`,
      }
    }
    await ctx.sleep(1000)
    if (looksLikeLoginUrl(this.page.url())) {
      return {
        status: 'needs_human',
        reason: 'login',
        message: '浏览器尚未登录 Microsoft Rewards，请先在账号页点击「连接账号」完成登录。',
      }
    }
    let points: number | null = null
    for (let attempt = 0; attempt < 10 && points === null; attempt += 1) {
      if (looksLikeLoginUrl(this.page.url())) break
      points = await this.refreshPoints()
      if (points === null) await ctx.sleep(500)
    }
    if (points !== null) {
      this.verified = true
      return null
    }
    const bodyText = await this.page.locator('body').innerText({ timeout: 5000 }).catch(() => '')
    const dashboardLike = /可用积分|可用點數|Available points/i.test(bodyText) || this.page.url().includes('/dashboard')
    if (!dashboardLike && /sign\s*in|登录|登入/i.test(bodyText.slice(0, 4000))) {
      return {
        status: 'needs_human',
        reason: 'login',
        message: '浏览器尚未登录 Microsoft Rewards，请先在账号页点击「连接账号」完成登录。',
      }
    }
    return {
      status: 'failed',
      code: 'LIVE_DASHBOARD_UNAVAILABLE',
      message: '无法读取 Microsoft Rewards 面板数据，可能是登录失效或站点已改版。请手动检查登录状态。',
    }
  }

  private loginBlocked(): TaskResult | null {
    if (!looksLikeLoginUrl(this.page.url())) return null
    return {
      status: 'needs_human',
      reason: 'login',
      message: '浏览器尚未登录 Microsoft Rewards，请先在账号页点击「连接账号」完成登录。',
    }
  }

  private async openDashboard(ctx: TaskContext): Promise<string> {
    try {
      await this.page.goto(REWARDS_HOME, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    } catch {
      // 具体错误由后续页面文本/进度读取统一报告，避免把网络异常误判为登录失效。
    }
    await ctx.sleep(2500)
    return await this.page.locator('body').innerText({ timeout: 5000 }).catch(() => '')
  }

  /** 「积分赚取」页的页头不带「可用积分」标签；操作完成后回面板读取余额，用于同步积分。 */
  private async readDashboardPoints(ctx: TaskContext): Promise<number | null> {
    const text = await this.openDashboard(ctx)
    const points = parseAvailablePointsFromText(text)
    if (points !== null) this.availablePoints = points
    return points
  }

  /**
   * 读取「积分赚取」页的连续打卡进度。页面是 Next.js 服务端渲染，进度来自可见文本：
   * 必应搜索「搜索: 1/1」、每日活动「活动: 0/3」、移动应用「签到: 0/1」。
   */
  private async readEarn(
    ctx: TaskContext,
    expect?: (progress: RewardsProgress) => boolean,
  ): Promise<EarnState> {
    await this.page.goto(REWARDS_EARN, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => {})
    let text = ''
    let progress: RewardsProgress = {}
    let points: number | null = null
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await ctx.sleep(500)
      text = await this.page.locator('body').innerText({ timeout: 4000 }).catch(() => '')
      progress = parseRewardsProgress(text)
      points = parseAvailablePointsFromText(text)
      const hasProgress = Boolean(progress.search || progress.daily || progress.mobile || progress.dailyTasks)
      if (hasProgress && (!expect || expect(progress))) break
      if (attempt >= 1 && attempt % 2 === 0) {
        await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {})
      }
    }
    if (points !== null) this.availablePoints = points
    return { progress, points, text }
  }

  /** 找到 Rewards 面板「每日活动」区块内的活动卡片；返回时给卡片打上 data-rc-daily-card 供点击。 */
  private async findDailyCards(): Promise<DailyCardInfo[]> {
    return await this.page.evaluate(() => {
      const doc = (globalThis as any).document
      const headings: any[] = Array.from(doc.querySelectorAll('h1,h2,h3,h4'))
      const heading = headings.find((el: any) => (el.textContent || '').trim() === '每日活动')
      let root: any = heading ? heading.closest('section') : null
      if (!root && heading) {
        root = heading
        for (let i = 0; i < 4 && root.parentElement; i += 1) root = root.parentElement as any
      }
      if (!root) root = doc.body
      const links: any[] = Array.from(root.querySelectorAll('a[href*="bing.com/"]')).filter((el: any) => {
        const rect = el.getBoundingClientRect()
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim()
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          /bing\.com\/search/.test(el.href) &&
          /(?:\+?10|已完成)/.test(text)
        )
      })
      return links.map((el: any, index: number) => {
        el.setAttribute('data-rc-daily-card', String(index))
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim()
        return { index, completed: text.includes('已完成'), text: text.slice(0, 120) }
      })
    })
  }

  private async clickDailyCard(index: number, ctx: TaskContext): Promise<boolean> {
    const card = this.page.locator(`[data-rc-daily-card="${index}"]`).first()
    if ((await card.count()) === 0) return false
    let popup: Page | null = null
    try {
      const [newPage] = await Promise.all([
        this.context.waitForEvent('page', { timeout: 6000 }).catch(() => null),
        card.click({ timeout: 6000 }),
      ])
      popup = newPage
    } catch (error) {
      ctx.log('warn', `点击每日活动卡片失败：${errorMessage(error)}`)
      return false
    }
    if (popup) {
      await popup.waitForLoadState('domcontentloaded', { timeout: 30_000 }).catch(() => {})
      await ctx.sleep(2500)
      await popup.close().catch(() => {})
    } else {
      await ctx.sleep(2500)
    }
    return true
  }

  private async completeDailyActivities(ctx: TaskContext): Promise<DailyOutcome> {
    await this.openDashboard(ctx)
    if (looksLikeLoginUrl(this.page.url())) {
      return { cardsBefore: 0, completedBefore: 0, clicked: 0, cardsAfter: 0, completedAfter: 0 }
    }
    let cards = await this.findDailyCards()
    const cardsBefore = cards.length
    const completedBefore = cards.filter((card) => card.completed).length
    let clicked = 0
    const attempted = new Set<string>()
    for (let round = 0; round < cardsBefore + 2; round += 1) {
      cards = await this.findDailyCards()
      const pending = cards.find((card) => !card.completed && !attempted.has(card.text))
      if (!pending) break
      attempted.add(pending.text)
      ctx.log(
        'info',
        `点击未完成的每日活动（${cards.length - cards.filter((card) => !card.completed).length}/${cards.length} 已完成）：${pending.text.slice(0, 60)}`,
      )
      const ok = await this.clickDailyCard(pending.index, ctx)
      if (!ok) break
      clicked += 1
      await this.openDashboard(ctx)
      if (looksLikeLoginUrl(this.page.url())) break
    }
    const after = await this.findDailyCards().catch(() => [])
    return {
      cardsBefore,
      completedBefore,
      clicked,
      cardsAfter: after.length,
      completedAfter: after.filter((card) => card.completed).length,
    }
  }

  private async performSearches(ctx: TaskContext, count: number): Promise<number> {
    let completed = 0
    for (let index = 0; index < count; index += 1) {
      if (ctx.signal.aborted) throw new Error('运行已取消')
      const topic = SEARCH_TOPICS[index % SEARCH_TOPICS.length]!
      let searchPage: Page | null = null
      try {
        // 新版 Rewards 的「必应搜索连续打卡」通过面板上的「立即搜索」入口计数；
        // 直接在地址栏打开 bing.com/search 不会让「搜索: 0/1」变为 1/1。
        await this.page.goto(REWARDS_EARN, { waitUntil: 'domcontentloaded', timeout: 60_000 })
        await ctx.sleep(1500)
        const streakButton = this.page.getByRole('button', { name: /必应搜索连续打卡/ }).first()
        if (await streakButton.count()) {
          await streakButton.click({ timeout: 5000 }).catch(() => {})
          await ctx.sleep(1000)
        }
        const startLink = this.page.getByRole('link', { name: '立即搜索', exact: true }).first()
        if (await startLink.count()) {
          const [newPage] = await Promise.all([
            this.context.waitForEvent('page', { timeout: 8000 }).catch(() => null),
            startLink.click({ timeout: 5000 }).catch(() => {}),
          ])
          searchPage = newPage
        }
        if (!searchPage) {
          searchPage = await this.context.newPage()
          await searchPage.goto('https://www.bing.com/?form=ML2PCO', {
            waitUntil: 'domcontentloaded',
            timeout: 45_000,
          })
        }
        await searchPage.waitForLoadState('domcontentloaded', { timeout: 30_000 }).catch(() => {})
        await ctx.sleep(1200)
        const input = searchPage.locator('textarea[name="q"], input[name="q"], #sb_form_q').first()
        if ((await input.count()) === 0) {
          ctx.log('warn', '没有找到必应搜索框，无法完成搜索打卡')
          await searchPage.close().catch(() => {})
          continue
        }
        await input.fill(topic)
        await input.press('Enter')
        await searchPage.waitForLoadState('domcontentloaded', { timeout: 30_000 }).catch(() => {})
        await ctx.sleep(2500)
        completed += 1
        ctx.log('info', `必应搜索打卡 ${completed}/${count} · 「${topic}」`)
        await searchPage.close().catch(() => {})
        await ctx.sleep(1000)
      } catch (error) {
        ctx.log('warn', `第 ${index + 1} 次搜索未完成：${errorMessage(error)}`)
        if (searchPage && searchPage !== this.page) await searchPage.close().catch(() => {})
      }
      if (index < count - 1) await ctx.sleep(2000)
    }
    return completed
  }

  /** 找到 Rewards「积分赚取」页「日常任务」区块内的任务卡片；只保留带积分或已完成标记的任务。 */
  private async findDailyTaskCards(): Promise<DailyCardInfo[]> {
    return await this.page.evaluate(() => {
      const doc = (globalThis as any).document
      const headings: any[] = Array.from(doc.querySelectorAll('h1,h2,h3,h4'))
      const heading = headings.find((el: any) => (el.textContent || '').trim() === '日常任务')
      let root: any = heading ? heading.closest('section') : null
      if (!root && heading) {
        root = heading
        for (let i = 0; i < 4 && root.parentElement; i += 1) root = root.parentElement as any
      }
      if (!root) root = doc.body
      const links: any[] = Array.from(root.querySelectorAll('a[href]')).filter((el: any) => {
        const rect = el.getBoundingClientRect()
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim()
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          /(?:\+\d+|已完成)/.test(text) &&
          /(?:bing\.com|rewards\.(?:bing|microsoft)\.com)/i.test(el.href)
        )
      })
      return links.map((el: any, index: number) => {
        el.setAttribute('data-rc-daily-task', String(index))
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim()
        return { index, completed: text.includes('已完成'), text: text.slice(0, 140) }
      })
    })
  }

  /** 必应首页小测验：依次选第一个选项并继续，直到出现结果页；不依赖题目答案。 */
  private async completeQuizPage(page: Page, ctx: TaskContext): Promise<void> {
    for (let round = 0; round < 16; round += 1) {
      if (ctx.signal.aborted) throw new Error('运行已取消')
      await ctx.sleep(700)
      const option = page
        .locator('a.acf-button-standard__link, button.acf-button-standard__link')
        .filter({ hasText: /^[A-D][.、．:：\s]/ })
        .first()
      if (await option.isVisible().catch(() => false)) {
        await option.click({ timeout: 5000 }).catch(() => {})
        await ctx.sleep(900)
        continue
      }
      const result = page.getByText('查看结果', { exact: true }).first()
      if (await result.isVisible().catch(() => false)) {
        await result.click({ timeout: 5000 }).catch(() => {})
        await ctx.sleep(1800)
        return
      }
      const next = page.getByText('下一个', { exact: true }).first()
      if (await next.isVisible().catch(() => false)) {
        await next.click({ timeout: 5000 }).catch(() => {})
        await ctx.sleep(900)
        continue
      }
      break
    }
  }

  private async completeDailyTaskCard(index: number, ctx: TaskContext): Promise<boolean> {
    const card = this.page.locator(`[data-rc-daily-task="${index}"]`).first()
    if ((await card.count()) === 0) return false
    let popup: Page | null = null
    try {
      const [newPage] = await Promise.all([
        this.context.waitForEvent('page', { timeout: 6000 }).catch(() => null),
        card.click({ timeout: 6000 }),
      ])
      popup = newPage
    } catch (error) {
      ctx.log('warn', `点击日常任务卡片失败：${errorMessage(error)}`)
      return false
    }
    if (!popup) {
      await ctx.sleep(3500)
      return true
    }
    await popup.waitForLoadState('domcontentloaded', { timeout: 30_000 }).catch(() => {})
    await ctx.sleep(2500)
    const url = popup.url()
    if (/imagepuzzle/i.test(url)) {
      // 拼图任务：打开拼图页并等待加载即可计入日常任务（实测无需实际拖拽）。
      await ctx.sleep(3500)
    } else if (/Bing(?:%20|\+| )Homepage(?:%20|\+| )quiz|form=ML2BF1/i.test(url)) {
      await this.completeQuizPage(popup, ctx)
    } else {
      await ctx.sleep(2500)
    }
    await popup.close().catch(() => {})
    return true
  }

  private async runDailyTasks(ctx: TaskContext): Promise<TaskResult> {
    const before = await this.readEarn(ctx)
    const blocked = this.loginBlocked()
    if (blocked) return blocked
    const beforeTasks = before.progress.dailyTasks
    const beforePoints = before.points ?? this.availablePoints
    if (beforeTasks && beforeTasks.total === 0) {
      return {
        status: 'success',
        message: '今日没有日常任务（0/0），无需执行',
        pointsSnapshot: beforePoints !== null ? { available: beforePoints } : undefined,
        detail: { live: true, skipped: true, dailyTasks: beforeTasks },
      }
    }
    if (beforeTasks && beforeTasks.total > 0 && beforeTasks.done >= beforeTasks.total) {
      ctx.log('info', `面板显示今日日常任务已完成（${beforeTasks.done}/${beforeTasks.total}），跳过重复点击`)
      return {
        status: 'success',
        message: `今日日常任务已完成（${beforeTasks.done}/${beforeTasks.total}），无需重复点击`,
        pointsSnapshot: beforePoints !== null ? { available: beforePoints } : undefined,
        detail: { live: true, skipped: true, dailyTasks: beforeTasks },
      }
    }
    let cards = await this.findDailyTaskCards()
    if (cards.length === 0 && !beforeTasks) {
      return {
        status: 'failed',
        code: 'LIVE_DAILY_TASKS_NOT_FOUND',
        message: '没有在 Rewards 面板找到「日常任务」卡片或进度；可能页面改版、账号地区不支持或今日没有日常任务。',
        detail: { live: true },
      }
    }
    let clicked = 0
    const attempted = new Set<string>()
    for (let round = 0; round < 10; round += 1) {
      cards = await this.findDailyTaskCards()
      const pending = cards.find((card) => !card.completed && !attempted.has(card.text))
      if (!pending) break
      attempted.add(pending.text)
      ctx.log(
        'info',
        `发现未完成的日常任务（${cards.filter((card) => card.completed).length}/${cards.length} 已完成）：${pending.text.slice(0, 70)}`,
      )
      const ok = await this.completeDailyTaskCard(pending.index, ctx)
      if (ok) clicked += 1
      await ctx.sleep(1500)
      const state = await this.readEarn(ctx)
      const tasks = state.progress.dailyTasks
      if (tasks && tasks.total > 0 && tasks.done >= tasks.total) break
    }
    const after = await this.readEarn(ctx)
    const dailyTasks = after.progress.dailyTasks
    const pointsAfter = (await this.readDashboardPoints(ctx)) ?? after.points
    const delta = beforePoints !== null && pointsAfter !== null ? pointsAfter - beforePoints : null
    if (dailyTasks && dailyTasks.total === 0) {
      return {
        status: 'success',
        message: '今日没有日常任务（0/0），无需执行',
        pointsSnapshot: pointsAfter !== null ? { available: pointsAfter } : undefined,
        detail: { live: true, clicked, dailyTasks },
      }
    }
    if (dailyTasks && dailyTasks.total > 0 && dailyTasks.done >= dailyTasks.total) {
      const suffix = delta !== null && delta > 0 ? `，+${delta} 积分` : ''
      ctx.log('success', `日常任务已完成 ${dailyTasks.done}/${dailyTasks.total}${suffix}`)
      return {
        status: 'success',
        message: `日常任务已完成 ${dailyTasks.done}/${dailyTasks.total}${suffix}`,
        pointsSnapshot: pointsAfter !== null ? { available: pointsAfter } : undefined,
        detail: { live: true, clicked, dailyTasks, pointsDelta: delta },
      }
    }
    if (clicked > 0 || (beforeTasks && dailyTasks && dailyTasks.done > beforeTasks.done)) {
      return {
        status: 'partial',
        message: `已完成部分日常任务（${dailyTasks ? `${dailyTasks.done}/${dailyTasks.total}` : '未知'}），仍有未完成项；可稍后重跑本任务继续处理。`,
        pointsSnapshot: pointsAfter !== null ? { available: pointsAfter } : undefined,
        detail: { live: true, clicked, dailyTasks, pointsDelta: delta },
      }
    }
    return {
      status: 'failed',
      code: 'LIVE_DAILY_TASKS_FAILED',
      message: `未能完成日常任务${dailyTasks ? `（当前 ${dailyTasks.done}/${dailyTasks.total}）` : ''}；请检查页面或手动处理。`,
      detail: { live: true, clicked, dailyTasks },
    }
  }

  private async runDaily(ctx: TaskContext): Promise<TaskResult> {
    const before = await this.readEarn(ctx)
    const blocked = this.loginBlocked()
    if (blocked) return blocked
    const beforeDaily = before.progress.daily
    const beforePoints = before.points ?? this.availablePoints
    if (beforeDaily && beforeDaily.total > 0 && beforeDaily.done >= beforeDaily.total) {
      ctx.log('info', `面板显示今日每日活动已完成（${beforeDaily.done}/${beforeDaily.total}），跳过重复点击`)
      return {
        status: 'success',
        message: `今日每日活动已完成（${beforeDaily.done}/${beforeDaily.total}），无需重复点击`,
        pointsSnapshot: beforePoints !== null ? { available: beforePoints } : undefined,
        detail: { live: true, skipped: true, daily: beforeDaily },
      }
    }

    ctx.log('info', `当前每日活动进度：${beforeDaily ? `${beforeDaily.done}/${beforeDaily.total}` : '未读取到'}，开始点击未完成卡片`)
    const outcome = await this.completeDailyActivities(ctx)
    if (looksLikeLoginUrl(this.page.url())) {
      const login = this.loginBlocked()
      if (login) return login
    }
    if (outcome.cardsBefore === 0 && !beforeDaily) {
      return {
        status: 'failed',
        code: 'LIVE_DAILY_ACTIVITY_NOT_FOUND',
        message: '没有在 Rewards 面板找到「每日活动」卡片或进度；可能页面改版、账号地区不支持或今日没有活动。',
        detail: { live: true, outcome },
      }
    }

    const after = await this.readEarn(ctx, (p) => {
      if (!p.daily) return true
      if (p.daily.done >= p.daily.total) return true
      return outcome.clicked === 0
    })
    const daily = after.progress.daily
    const pointsAfter = (await this.readDashboardPoints(ctx)) ?? after.points
    const delta = beforePoints !== null && pointsAfter !== null ? pointsAfter - beforePoints : null
    if (daily && daily.total > 0 && daily.done >= daily.total) {
      const suffix = delta !== null && delta > 0 ? `，+${delta} 积分` : ''
      ctx.log('success', `每日活动已完成 ${daily.done}/${daily.total} 项${suffix}`)
      return {
        status: 'success',
        message: `每日活动已完成 ${daily.done}/${daily.total} 项${suffix}`,
        pointsSnapshot: pointsAfter !== null ? { available: pointsAfter } : undefined,
        detail: { live: true, clicked: outcome.clicked, daily, pointsDelta: delta },
      }
    }
    if (outcome.cardsBefore > 0 && outcome.completedAfter >= outcome.cardsBefore) {
      const suffix = delta !== null && delta > 0 ? `，+${delta} 积分` : ''
      return {
        status: 'success',
        message: `每日活动卡片已全部完成（${outcome.completedAfter}/${outcome.cardsBefore}）${suffix}`,
        pointsSnapshot: pointsAfter !== null ? { available: pointsAfter } : undefined,
        detail: { live: true, clicked: outcome.clicked, outcome, daily, pointsDelta: delta },
      }
    }
    if (outcome.clicked > 0) {
      return {
        status: 'partial',
        message: `已点击 ${outcome.clicked} 个每日活动卡片，但面板进度为 ${daily ? `${daily.done}/${daily.total}` : '未知'}；请稍后刷新确认。`,
        pointsSnapshot: pointsAfter !== null ? { available: pointsAfter } : undefined,
        detail: { live: true, clicked: outcome.clicked, outcome, daily, pointsDelta: delta },
      }
    }
    return {
      status: 'failed',
      code: 'LIVE_DAILY_ACTIVITY_FAILED',
      message: `未能完成每日活动${daily ? `（当前 ${daily.done}/${daily.total}）` : ''}；请检查页面或手动处理。`,
      detail: { live: true, outcome, daily },
    }
  }

  private async runSearch(ctx: TaskContext): Promise<TaskResult> {
    const count = Math.max(0, Math.min(50, Math.floor(Number(ctx.config.desktopCount) || 0)))
    const before = await this.readEarn(ctx)
    const blocked = this.loginBlocked()
    if (blocked) return blocked
    const searchBefore = before.progress.search
    const beforePoints = before.points ?? this.availablePoints
    if (searchBefore && searchBefore.total > 0 && searchBefore.done >= searchBefore.total) {
      ctx.log('info', `面板显示今日必应搜索打卡已完成（${searchBefore.done}/${searchBefore.total}），跳过重复搜索`)
      return {
        status: 'success',
        message: `今日必应搜索打卡已完成（${searchBefore.done}/${searchBefore.total}），无需再搜索`,
        pointsSnapshot: beforePoints !== null ? { available: beforePoints } : undefined,
        detail: { live: true, skipped: true, search: searchBefore },
      }
    }
    if (count === 0) {
      return {
        status: 'failed',
        code: 'LIVE_SEARCH_DISABLED',
        message: '搜索次数配置为 0，未执行搜索；请把「每日搜索次数（桌面端）」设为至少 1 次。',
      }
    }

    ctx.log(
      'info',
      `当前必应搜索打卡进度 ${searchBefore ? `${searchBefore.done}/${searchBefore.total}` : '未读取到'}；本次执行 ${count} 次桌面搜索`,
    )
    const completed = await this.performSearches(ctx, count)
    if (completed === 0) {
      return {
        status: 'failed',
        code: 'LIVE_SEARCH_FAILED',
        message: '必应搜索没能完成，请检查网络和登录状态。',
        detail: { live: true, completed },
      }
    }
    await ctx.sleep(2000)
    const after = await this.readEarn(ctx, (p) => Boolean(p.search && p.search.done >= p.search.total) || !p.search)
    const searchAfter = after.progress.search
    const pointsAfter = (await this.readDashboardPoints(ctx)) ?? after.points
    const delta = beforePoints !== null && pointsAfter !== null ? pointsAfter - beforePoints : null
    if (searchAfter && searchAfter.total > 0 && searchAfter.done >= searchAfter.total) {
      const suffix = delta !== null && delta > 0 ? `，+${delta} 积分` : ''
      ctx.log('success', `今日必应搜索打卡已完成（${searchAfter.done}/${searchAfter.total}）`)
      return {
        status: 'success',
        message: `完成 ${completed} 次必应搜索，今日搜索打卡已完成（${searchAfter.done}/${searchAfter.total}）${suffix}`,
        pointsSnapshot: pointsAfter !== null ? { available: pointsAfter } : undefined,
        detail: { live: true, completed, search: searchAfter, pointsDelta: delta },
      }
    }
    if (!searchAfter) {
      return {
        status: 'partial',
        message: `已完成 ${completed} 次必应搜索，但无法读取「搜索 1/1」进度；请稍后刷新 Rewards 面板确认。`,
        pointsSnapshot: pointsAfter !== null ? { available: pointsAfter } : undefined,
        detail: { live: true, completed, search: searchBefore, pointsDelta: delta },
      }
    }
    return {
      status: 'partial',
      message: `已通过 Rewards「立即搜索」完成 ${completed} 次必应搜索，但面板仍显示搜索打卡 ${searchAfter.done}/${searchAfter.total}（Rewards 进度可能延迟更新）；请稍后重跑本任务确认，不会重复刷搜索。`,
      pointsSnapshot: pointsAfter !== null ? { available: pointsAfter } : undefined,
      detail: { live: true, completed, search: searchAfter, pointsDelta: delta },
    }
  }

  private async runActivities(ctx: TaskContext): Promise<TaskResult> {
    const before = await this.readEarn(ctx)
    const blocked = this.loginBlocked()
    if (blocked) return blocked
    if (!before.progress.search && !before.progress.daily) {
      return {
        status: 'failed',
        code: 'LIVE_PROGRESS_UNAVAILABLE',
        message: '无法读取「活动」或「连续打卡任务」的进度，可能页面已改版；请手动检查 Rewards 面板。',
        detail: { live: true },
      }
    }
    const beforePoints = before.points ?? this.availablePoints
    let didSearch = 0
    if (!before.progress.search || before.progress.search.done < before.progress.search.total) {
      ctx.log('info', '「活动」中的必应搜索打卡尚未完成，补做 1 次必应搜索')
      didSearch = await this.performSearches(ctx, 1)
      await ctx.sleep(2000)
    } else {
      ctx.log('info', `必应搜索打卡已完成（${before.progress.search.done}/${before.progress.search.total}）`)
    }
    const afterSearch = await this.readEarn(ctx, (p) => Boolean(p.search && p.search.done >= p.search.total) || !p.search)
    let dailyOutcome: DailyOutcome | null = null
    if (!afterSearch.progress.daily || afterSearch.progress.daily.done < afterSearch.progress.daily.total) {
      ctx.log('info', '「活动」中的每日活动尚未全部完成，补做未完成的每日活动卡片')
      dailyOutcome = await this.completeDailyActivities(ctx)
    } else {
      ctx.log('info', `每日活动已完成（${afterSearch.progress.daily.done}/${afterSearch.progress.daily.total}）`)
    }
    const after = await this.readEarn(ctx)
    const search = after.progress.search
    const daily = after.progress.daily
    const mobile = after.progress.mobile
    const searchOk = search ? search.done >= search.total : true
    const dailyOk = daily ? daily.done >= daily.total : true
    const manual: string[] = []
    if (!mobile || mobile.done < mobile.total) {
      manual.push(mobile ? `移动应用签到 ${mobile.done}/${mobile.total}（需在 Bing 手机 App 内签到）` : '移动应用签到（需在 Bing 手机 App 内签到）')
    }
    manual.push('Edge 浏览打卡（需在 Edge 中激活）')
    const parts: string[] = []
    if (search) parts.push(`必应搜索 ${search.done}/${search.total}`)
    if (daily) parts.push(`每日活动 ${daily.done}/${daily.total}`)
    if (mobile) parts.push(`移动应用签到 ${mobile.done}/${mobile.total}`)
    const manualNote = `；${manual.join('、')} 需在对应应用中手动完成`
    const pointsAfter = (await this.readDashboardPoints(ctx)) ?? after.points
    const delta = beforePoints !== null && pointsAfter !== null ? pointsAfter - beforePoints : null
    if (searchOk && dailyOk) {
      ctx.log('success', `网页可完成的打卡已核对：${parts.join('，') || '无进度数据'}${manualNote}`)
      return {
        status: 'success',
        message: `活动与连续打卡：${parts.length ? parts.join('，') : '网页可完成项已完成'}${manualNote}`,
        pointsSnapshot: pointsAfter !== null ? { available: pointsAfter } : undefined,
        detail: {
          live: true,
          search,
          daily,
          mobile,
          didSearch,
          dailyClicked: dailyOutcome?.clicked ?? 0,
          manual,
          pointsDelta: delta,
        },
      }
    }
    return {
      status: 'partial',
      message: `活动进度尚未全部完成：${parts.join('，') || '未能读取进度'}${manualNote}`,
      pointsSnapshot: pointsAfter !== null ? { available: pointsAfter } : undefined,
      detail: {
        live: true,
        search,
        daily,
        mobile,
        didSearch,
        dailyClicked: dailyOutcome?.clicked ?? 0,
        manual,
        pointsDelta: delta,
      },
    }
  }

  async executeTask(definition: TaskDefinition, ctx: TaskContext): Promise<TaskResult> {
    const ready = await this.ensureReady(ctx)
    if (ready) return ready

    if (definition.id === 'session.check') {
      const points = this.availablePoints ?? (await this.refreshPoints())
      if (points !== null) {
        ctx.log('success', `会话有效，当前可用积分为 ${points}（真实面板）`)
        return {
          status: 'success',
          message: '会话体检通过（浏览器）',
          pointsSnapshot: { available: points },
          detail: { live: true, availablePoints: points },
        }
      }
      return {
        status: 'partial',
        message: '页面可访问，但无法读取当前积分余额',
        detail: { live: true },
      }
    }

    if (definition.id === 'rewards.daily') return await this.runDaily(ctx)
    if (definition.id === 'rewards.search') return await this.runSearch(ctx)
    if (definition.id === 'rewards.activities') return await this.runActivities(ctx)
    if (definition.id === 'rewards.dailyTasks') return await this.runDailyTasks(ctx)

    return {
      status: 'failed',
      code: 'LIVE_UNKNOWN_TASK',
      message: `浏览器运行器没有为任务 ${definition.id} 实现处理逻辑`,
    }
  }

  async close(): Promise<void> {
    this.runtime.releaseContext(this.context)
    await this.context.close().catch(() => {})
  }
}
