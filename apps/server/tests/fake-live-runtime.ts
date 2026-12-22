import type { AccountDto } from '@rewards-console/contracts'
import type { AccountsService } from '../src/services/accounts'
import type { LiveRunSession, LiveRuntime } from '../src/tasks/live-runtime'
import type { TaskContext, TaskDefinition, TaskResult } from '../src/tasks/types'

/**
 * 测试用浏览器运行器：不启动 Chromium、不访问 Microsoft，只让 RunManager / 调度 / 通知
 * 的集成测试可以在无网络环境下运行。生产环境使用 PlaywrightLiveRuntime。
 */
export class FakeLiveRuntime implements LiveRuntime {
  private accounts: AccountsService | null = null

  constructor(private readonly delayMs = 1) {}

  bindAccounts(accounts: AccountsService): void {
    this.accounts = accounts
  }

  async startLogin(account: AccountDto): Promise<string> {
    this.accounts?.setSessionState(account.id, 'connected', '浏览器会话已连接（测试运行器）', { checkedNow: true })
    return '登录窗口已在远程桌面中打开（测试运行器）。'
  }

  async cleanupProfile(): Promise<void> {}

  async close(): Promise<void> {}

  async createSession(_account: AccountDto, _runId: string): Promise<LiveRunSession> {
    return {
      executeTask: (definition, ctx) => executeFakeTask(definition, ctx, this.delayMs),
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
      ctx.log('info', '检查本地会话状态…')
      await waitPhase(ctx, delayMs)
      ctx.log('success', '会话有效，账号处于已连接状态（测试运行器）')
      await waitPhase(ctx, delayMs)
      return { status: 'success', message: '会话体检通过（测试运行器）', detail: { fake: true } }
    }
    case 'rewards.daily': {
      ctx.log('info', '打开 Microsoft Rewards 每日活动面板…')
      await waitPhase(ctx, delayMs)
      ctx.log('info', '已定位每日活动卡片，正在确认今天的完成状态')
      await waitPhase(ctx, delayMs)
      ctx.log('success', '每日活动完成，+30 积分（测试运行器）')
      await waitPhase(ctx, delayMs)
      return {
        status: 'success',
        message: '每日活动完成（测试运行器）',
        pointsEarned: 30,
        detail: { fake: true, dailyActivities: 3, pointsEarned: 30 },
      }
    }
    case 'rewards.search': {
      const desktopCount = Math.max(0, Number(ctx.config.desktopCount ?? 1) || 0)
      if (desktopCount === 0) {
        return { status: 'success', message: '没有配置搜索次数，已跳过（测试运行器）', pointsEarned: 0 }
      }
      ctx.log('info', `准备执行搜索：桌面端 ${desktopCount} 次（测试运行器）`)
      await waitPhase(ctx, delayMs)
      ctx.log('info', `桌面端搜索 ${desktopCount}/${desktopCount} · 示例词「今日天气」`, {
        progress: desktopCount,
        total: desktopCount,
      })
      await waitPhase(ctx, delayMs)
      const pointsEarned = desktopCount * 3
      ctx.log('success', `搜索任务完成：共 ${desktopCount} 次，+${pointsEarned} 积分（测试运行器）`)
      return {
        status: 'success',
        message: `完成 ${desktopCount} 次搜索（测试运行器）`,
        pointsEarned,
        detail: { fake: true, desktopCount, pointsEarned },
      }
    }
    case 'rewards.activities': {
      ctx.log('info', '读取「活动」与「连续打卡任务」的进度…')
      await waitPhase(ctx, delayMs)
      ctx.log('info', '核对必应搜索 1/1 与每日活动 3/3 的完成状态')
      await waitPhase(ctx, delayMs)
      ctx.log('info', '移动应用签到与 Edge 激活需要手动完成（测试运行器）')
      await waitPhase(ctx, delayMs)
      ctx.log('success', '网页可完成的必应搜索与每日活动已核对，+30 积分（测试运行器）')
      return {
        status: 'success',
        message: '活动与连续打卡完成（测试运行器）',
        pointsEarned: 30,
        detail: { fake: true, bingSearch: true, dailyActivities: true, pointsEarned: 30 },
      }
    }
    case 'rewards.dailyTasks': {
      ctx.log('info', '打开 Rewards「积分赚取」页的「日常任务」区域…')
      await waitPhase(ctx, delayMs)
      ctx.log('info', '依次处理未完成的搜索、测验与拼图任务')
      await waitPhase(ctx, delayMs)
      ctx.log('success', '日常任务完成，+40 积分（测试运行器）')
      await waitPhase(ctx, delayMs)
      return {
        status: 'success',
        message: '日常任务完成（测试运行器）',
        pointsEarned: 40,
        detail: { fake: true, dailyTasks: 4, pointsEarned: 40 },
      }
    }
    default:
      return {
        status: 'failed',
        code: 'FAKE_UNKNOWN_TASK',
        message: `测试运行器没有为任务 ${definition.id} 实现处理逻辑`,
      }
  }
}
