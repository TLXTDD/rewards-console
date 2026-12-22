import type { TaskContext, TaskDefinition, TaskResult } from './types'

const demoQueries = ['今日天气', '秋季旅行灵感', '健康早餐推荐', '城市骑行路线', '一周阅读清单', '海边摄影技巧']

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

async function waitPhase(ctx: TaskContext, multiplier = 1): Promise<void> {
  await ctx.sleep(Math.max(1, ctx.phaseMs) * multiplier)
}

/**
 * 完全确定性的演示执行器：不访问网络，也不接触真实 Microsoft 账号。
 * 因此界面会一直显示演示模式横幅。
 */
export async function executeDemoTask(task: TaskDefinition, ctx: TaskContext): Promise<TaskResult> {
  switch (task.id) {
    case 'session.check': {
      ctx.log('info', '检查本地会话状态…')
      await waitPhase(ctx)
      ctx.log('success', '会话有效，账号处于已连接状态（演示）')
      await waitPhase(ctx)
      return {
        status: 'success',
        message: '会话体检通过（演示）',
        detail: { demo: true },
      }
    }

    case 'rewards.daily': {
      ctx.log('info', '打开 Microsoft Rewards 每日活动面板…')
      await waitPhase(ctx)
      ctx.log('info', '已定位每日活动卡片，正在确认今天的完成状态')
      await waitPhase(ctx)
      ctx.log('success', '每日活动完成，+30 演示积分（3 个 +10 活动卡片）')
      await waitPhase(ctx)
      return {
        status: 'success',
        message: '每日活动完成（演示）',
        pointsEarned: 30,
        detail: { demo: true, dailyActivities: 3, pointsEarned: 30 },
      }
    }

    case 'rewards.search': {
      const desktopCount = Math.max(0, num(ctx.config.desktopCount, 1))
      const total = desktopCount
      if (total === 0) {
        ctx.log('warn', '搜索次数配置为 0，本次没有执行搜索')
        return { status: 'success', message: '没有配置搜索次数，已跳过（演示）', pointsEarned: 0 }
      }
      ctx.log('info', `准备执行搜索：桌面端 ${desktopCount} 次（当前 Rewards 每日搜索打卡只需 1 次）`)
      await waitPhase(ctx)

      const checkpoints = desktopCount <= 3 ? 1 : 3
      let done = 0
      for (let step = 1; step <= checkpoints; step += 1) {
        const target = Math.round((desktopCount * step) / checkpoints)
        const query = demoQueries[step % demoQueries.length]
        await waitPhase(ctx)
        done = target
        ctx.log('info', `桌面端搜索 ${done}/${desktopCount} · 示例词「${query}」`, { progress: done, total: desktopCount })
      }
      ctx.log('success', `桌面端搜索完成（${done}/${desktopCount}）`)

      const pointsEarned = desktopCount * 3
      ctx.log('success', `搜索任务完成：共 ${total} 次，按演示规则 +${pointsEarned} 积分`)
      return {
        status: 'success',
        message: `完成 ${total} 次搜索（演示）`,
        pointsEarned,
        detail: { demo: true, desktopCount, pointsEarned },
      }
    }

    case 'rewards.activities': {
      ctx.log('info', '读取「活动」与「连续打卡任务」的进度…')
      await waitPhase(ctx)
      ctx.log('info', '核对必应搜索 1/1 与每日活动 3/3 的完成状态')
      await waitPhase(ctx)
      ctx.log('info', '移动应用签到与 Edge 激活需要手动完成（演示模式不访问真实页面）')
      await waitPhase(ctx)
      ctx.log('success', '网页可完成的必应搜索与每日活动已核对，+30 演示积分')
      return {
        status: 'success',
        message: '活动与连续打卡完成（演示）',
        pointsEarned: 30,
        detail: { demo: true, bingSearch: true, dailyActivities: true, pointsEarned: 30 },
      }
    }

    case 'rewards.dailyTasks': {
      ctx.log('info', '打开 Rewards「积分赚取」页的「日常任务」区域…')
      await waitPhase(ctx)
      ctx.log('info', '依次处理未完成的搜索、测验与拼图任务')
      await waitPhase(ctx)
      ctx.log('success', '日常任务完成（演示），+40 演示积分')
      await waitPhase(ctx)
      return {
        status: 'success',
        message: '日常任务完成（演示）',
        pointsEarned: 40,
        detail: { demo: true, dailyTasks: 4, pointsEarned: 40 },
      }
    }

    default:
      return {
        status: 'failed',
        code: 'DEMO_UNKNOWN_TASK',
        message: `演示执行器没有为任务 ${task.id} 实现处理逻辑`,
      }
  }
}
