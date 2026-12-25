import type { AccountDto } from '@rewards-console/contracts'
import { serverT } from '../src/i18n'
import type { AccountsService } from '../src/services/accounts'
import type { AutoReloginResult, LiveRunSession, LiveRuntime, ReloginOptions } from '../src/tasks/live-runtime'
import type { TaskContext, TaskDefinition, TaskResult } from '../src/tasks/types'

/**
 * 测试用浏览器运行器：不启动 Chromium、不访问 Microsoft，只让 RunManager / 调度 / 通知
 * 的集成测试可以在无网络环境下运行。生产环境使用 PlaywrightLiveRuntime。
 */
export class FakeLiveRuntime implements LiveRuntime {
  private accounts: AccountsService | null = null
  /** 测试开关：开启后 canAutoRelogin 对保存密码的账号返回 true（默认关闭，旧用例不受影响）。 */
  autoReloginEnabled = false
  /** 测试可自定义的失败结果；为 null 时 relogin 模拟成功并保持当前积分。 */
  reloginOutcome: AutoReloginResult | null = null
  readonly reloginCalls: string[] = []
  private loginExpiredRemaining = new Map<string, number>()

  constructor(private readonly delayMs = 1) {}

  bindAccounts(accounts: AccountsService): void {
    this.accounts = accounts
  }

  enableAutoRelogin(enabled = true): void {
    this.autoReloginEnabled = enabled
  }

  /** 让指定账号接下来的 N 次任务执行返回 needs_human/login（模拟运行中掉登录）。 */
  expireLoginOnce(accountId: string, times = 1): void {
    this.loginExpiredRemaining.set(accountId, Math.max(0, times))
  }

  canAutoRelogin(account: AccountDto): boolean {
    return this.autoReloginEnabled && account.hasPassword
  }

  async relogin(account: AccountDto, options: ReloginOptions = {}): Promise<AutoReloginResult> {
    this.reloginCalls.push(account.id)
    if (options.signal?.aborted) {
      return {
        ok: false,
        reason: 'aborted',
        message: serverT('自动重新登录已取消（测试运行器）', 'Automatic re-login was cancelled (test runtime)'),
      }
    }
    if (this.reloginOutcome) return this.reloginOutcome
    const points = account.points
    this.accounts?.updatePoints(account.id, points, Math.max(account.lifetimePoints, points))
    this.accounts?.setSessionState(
      account.id,
      'connected',
      serverT(
        `计划运行自动重新登录成功，当前可用积分 ${points}（测试运行器）`,
        `Scheduled run re-authenticated automatically; current available points: ${points} (test runtime)`,
      ),
      { checkedNow: true },
    )
    return {
      ok: true,
      points,
      message: serverT(
        `已自动重新登录，当前可用积分 ${points}（测试运行器）`,
        `Automatically signed in again; current available points: ${points} (test runtime)`,
      ),
    }
  }

  async startLogin(account: AccountDto): Promise<string> {
    this.accounts?.setSessionState(
      account.id,
      'connected',
      serverT('浏览器会话已连接（测试运行器）', 'Browser session connected (test runtime)'),
      { checkedNow: true },
    )
    return serverT('登录窗口已在远程桌面中打开（测试运行器）。', 'The sign-in window is open in the remote desktop (test runtime).')
  }

  async cleanupProfile(): Promise<void> {}

  async close(): Promise<void> {}

  async createSession(_account: AccountDto, _runId: string): Promise<LiveRunSession> {
    return {
      executeTask: (definition, ctx) => {
        const remaining = this.loginExpiredRemaining.get(ctx.account.id) ?? 0
        if (remaining > 0) {
          this.loginExpiredRemaining.set(ctx.account.id, remaining - 1)
          ctx.log(
            'warn',
            serverT(
              '浏览器尚未登录 Microsoft Rewards（测试运行器）',
              'The browser is not signed in to Microsoft Rewards (test runtime)',
            ),
          )
          return Promise.resolve({
            status: 'needs_human',
            reason: 'login',
            message: serverT(
              '浏览器尚未登录 Microsoft Rewards，请先在账号页点击「连接账号」完成登录。（测试运行器）',
              'The browser is not signed in to Microsoft Rewards. Go to the Accounts page and click "Connect account" to sign in. (test runtime)',
            ),
          })
        }
        return executeFakeTask(definition, ctx, this.delayMs)
      },
      close: async () => {},
    }
  }
}

async function waitPhase(ctx: TaskContext, delayMs: number, multiplier = 1): Promise<void> {
  await ctx.sleep(Math.max(1, delayMs) * multiplier)
}

async function executeFakeTask(definition: TaskDefinition, ctx: TaskContext, delayMs: number): Promise<TaskResult> {
  switch (definition.id) {
    case 'session.check': {
      ctx.log('info', serverT('检查本地会话状态…', 'Checking local session state…'))
      await waitPhase(ctx, delayMs)
      ctx.log('success', serverT('会话有效，账号处于已连接状态（测试运行器）', 'Session is valid; account is connected (test runtime)'))
      await waitPhase(ctx, delayMs)
      return {
        status: 'success',
        message: serverT('会话体检通过（测试运行器）', 'Session check passed (test runtime)'),
        detail: { fake: true },
      }
    }
    case 'rewards.daily': {
      ctx.log('info', serverT('打开 Microsoft Rewards 每日活动面板…', 'Opening the Microsoft Rewards daily activities panel…'))
      await waitPhase(ctx, delayMs)
      ctx.log('info', serverT('已定位每日活动卡片，正在确认今天的完成状态', 'Found the daily activity cards; checking today’s completion status'))
      await waitPhase(ctx, delayMs)
      ctx.log('success', serverT('每日活动完成，+30 积分（测试运行器）', 'Daily activities completed, +30 points (test runtime)'))
      await waitPhase(ctx, delayMs)
      return {
        status: 'success',
        message: serverT('每日活动完成（测试运行器）', 'Daily activities completed (test runtime)'),
        pointsEarned: 30,
        detail: { fake: true, dailyActivities: 3, pointsEarned: 30 },
      }
    }
    case 'rewards.search': {
      const desktopCount = Math.max(0, Number(ctx.config.desktopCount ?? 1) || 0)
      if (desktopCount === 0) {
        return {
          status: 'success',
          message: serverT('没有配置搜索次数，已跳过（测试运行器）', 'No searches configured; skipped (test runtime)'),
          pointsEarned: 0,
        }
      }
      ctx.log('info', serverT(`准备执行搜索：桌面端 ${desktopCount} 次（测试运行器）`, `Preparing searches: ${desktopCount} on desktop (test runtime)`))
      await waitPhase(ctx, delayMs)
      ctx.log(
        'info',
        serverT(`桌面端搜索 ${desktopCount}/${desktopCount} · 示例词「今日天气」`, `Desktop search ${desktopCount}/${desktopCount} · sample query “today’s weather”`),
        {
        progress: desktopCount,
        total: desktopCount,
      })
      await waitPhase(ctx, delayMs)
      const pointsEarned = desktopCount * 3
      ctx.log(
        'success',
        serverT(`搜索任务完成：共 ${desktopCount} 次，+${pointsEarned} 积分（测试运行器）`, `Search task completed: ${desktopCount} ${desktopCount === 1 ? 'search' : 'searches'}, +${pointsEarned} points (test runtime)`),
      )
      return {
        status: 'success',
        message: serverT(`完成 ${desktopCount} 次搜索（测试运行器）`, `Completed ${desktopCount} ${desktopCount === 1 ? 'search' : 'searches'} (test runtime)`),
        pointsEarned,
        detail: { fake: true, desktopCount, pointsEarned },
      }
    }
    case 'rewards.activities': {
      ctx.log('info', serverT('读取「活动」与「连续打卡任务」的进度…', 'Reading Activities and Streaks progress…'))
      await waitPhase(ctx, delayMs)
      ctx.log('info', serverT('核对必应搜索 1/1 与每日活动 3/3 的完成状态', 'Verifying Bing search 1/1 and daily activities 3/3 completion'))
      await waitPhase(ctx, delayMs)
      ctx.log('info', serverT('移动应用签到与 Edge 激活需要手动完成（测试运行器）', 'Mobile app check-in and Edge activation must be done manually (test runtime)'))
      await waitPhase(ctx, delayMs)
      ctx.log('success', serverT('网页可完成的必应搜索与每日活动已核对，+30 积分（测试运行器）', 'Web Bing search and daily activities verified, +30 points (test runtime)'))
      return {
        status: 'success',
        message: serverT('活动与连续打卡完成（测试运行器）', 'Activities & streaks completed (test runtime)'),
        pointsEarned: 30,
        detail: { fake: true, bingSearch: true, dailyActivities: true, pointsEarned: 30 },
      }
    }
    case 'rewards.dailyTasks': {
      ctx.log('info', serverT('打开 Rewards「积分赚取」页的「日常任务」区域…', 'Opening the Daily tasks section of Rewards Earn…'))
      await waitPhase(ctx, delayMs)
      ctx.log('info', serverT('依次处理未完成的搜索、测验与拼图任务', 'Working through unfinished searches, quizzes, and puzzles'))
      await waitPhase(ctx, delayMs)
      ctx.log('success', serverT('日常任务完成，+40 积分（测试运行器）', 'Daily tasks completed, +40 points (test runtime)'))
      await waitPhase(ctx, delayMs)
      return {
        status: 'success',
        message: serverT('日常任务完成（测试运行器）', 'Daily tasks completed (test runtime)'),
        pointsEarned: 40,
        detail: { fake: true, dailyTasks: 4, pointsEarned: 40 },
      }
    }
    default:
      return {
        status: 'failed',
        code: 'FAKE_UNKNOWN_TASK',
        message: serverT(`测试运行器没有为任务 ${definition.id} 实现处理逻辑`, `The test runtime has no handler for task ${definition.id}`),
      }
  }
}
