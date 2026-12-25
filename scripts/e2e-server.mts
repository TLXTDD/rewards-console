import path from 'node:path'
import { buildApplication } from '../apps/server/src/app'
import { REPO_ROOT } from '../apps/server/src/config'
import type { AutoReloginResult } from '../apps/server/src/tasks/live-runtime'
import { FakeLiveRuntime } from '../apps/server/tests/fake-live-runtime'

/**
 * E2E 专用服务入口：使用测试运行器代替 Playwright Chromium，
 * 让浏览器测试可以覆盖界面、运行记录、计划与通知，而不访问 Microsoft。
 * 该文件只被 scripts/e2e.mjs 使用，生产入口是 apps/server/src/index.ts。
 */
try {
  process.loadEnvFile(path.join(REPO_ROOT, '.env'))
} catch {
  // .env 可选
}

const runtime = new FakeLiveRuntime(Number(process.env.E2E_FAKE_DELAY_MS ?? 25))
const { app, ctx } = await buildApplication({ serveStatic: true, liveRuntime: runtime })
runtime.bindAccounts(ctx.accounts)

/**
 * E2E 专用控制接口（只在 scripts/e2e-server.mts 注册，生产入口 apps/server/src/index.ts 不暴露）：
 * 让浏览器测试可以模拟「计划运行中账号掉登录」并验证自动重新登录；
 * 仍受正常登录会话保护（E2E 的 context.request 携带已登录 Cookie）。
 */
app.post('/api/__e2e/scheduled-relogin', async (request) => {
  const body = (request.body ?? {}) as {
    enabled?: boolean
    accountId?: string
    expireLoginTimes?: number
    resetTaskId?: string
    reloginOutcome?: AutoReloginResult | null
  }
  runtime.enableAutoRelogin(body.enabled !== false)
  if (body.reloginOutcome !== undefined) runtime.reloginOutcome = body.reloginOutcome
  if (body.accountId && body.expireLoginTimes && body.expireLoginTimes > 0) {
    runtime.expireLoginOnce(body.accountId, body.expireLoginTimes)
  }
  if (body.accountId && body.resetTaskId) {
    // 同一天前面步骤已完成过该任务；清除单条完成记录以模拟新一天的首次计划运行。
    ctx.db.prepare('DELETE FROM completions WHERE account_id = ? AND task_id = ?').run(body.accountId, body.resetTaskId)
  }
  return { ok: true }
})

app.addHook('onListen', async () => {
  console.log(`[e2e] 测试服务已就绪：http://${ctx.config.host}:${ctx.config.port}`)
})

try {
  await app.listen({ port: ctx.config.port, host: ctx.config.host })
} catch (error) {
  console.error('[e2e] 启动失败：', error instanceof Error ? error.message : String(error))
  await app.close().catch(() => {})
  process.exit(1)
}

let closing = false
const shutdown = async (signal: string): Promise<void> => {
  if (closing) return
  closing = true
  console.log(`[e2e] 已收到 ${signal} 信号，正在关闭…`)
  try {
    await app.close()
  } catch (error) {
    console.error('[e2e] 关闭过程中出错：', error)
  }
  process.exit(0)
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
