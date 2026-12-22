import path from 'node:path'
import { REPO_ROOT, loadConfig } from './config'
import { buildApplication } from './app'

try {
  process.loadEnvFile(path.join(REPO_ROOT, '.env'))
} catch {
  // .env 是可选配置；不存在时直接使用默认值。
}

const preview = loadConfig()

const { app, ctx } = await buildApplication({ serveStatic: true })

app.addHook('onListen', async () => {
  console.log(`[rewards-console] API 已就绪：http://${ctx.config.host}:${ctx.config.port}`)
  console.log(`[rewards-console] 数据目录：${ctx.config.dataDir}`)
  if (ctx.settings.get().mode === 'demo') {
    console.log('[rewards-console] 当前模式：演示 — 任务为本地模拟，不会联系 Microsoft 账号')
  } else {
    console.log('[rewards-console] 当前模式：真实 — Playwright 浏览器任务为实验性功能')
  }
})

try {
  await app.listen({ port: ctx.config.port, host: ctx.config.host })
} catch (error) {
  console.error('[rewards-console] 启动失败：', error instanceof Error ? error.message : String(error))
  await app.close().catch(() => {})
  process.exit(1)
}

void preview

let closing = false
const shutdown = async (signal: string): Promise<void> => {
  if (closing) return
  closing = true
  console.log(`\n[rewards-console] 已收到 ${signal} 信号，正在关闭…`)
  try {
    await app.close()
  } catch (error) {
    console.error('[rewards-console] 关闭过程中出错：', error)
  }
  process.exit(0)
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
