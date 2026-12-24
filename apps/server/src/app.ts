import fs from 'node:fs'
import path from 'node:path'
import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import fastifyStatic from '@fastify/static'
import type { FastifyInstance } from 'fastify'
import { serverT } from './i18n'
import { AppError, errorMessage } from './lib/errors'
import { loadConfig, type AppConfigOverrides } from './config'
import { loadOrCreateMasterKey } from './lib/crypto'
import { RunEventBus } from './lib/event-bus'
import { migrate, openDatabase } from './db/database'
import { AuthService } from './services/auth'
import { SettingsService } from './services/settings'
import { AccountsService } from './services/accounts'
import { ensureAccountTaskDefaults } from './services/task-settings'
import { NotificationService } from './services/notifications'
import { RunManager } from './services/runs'
import { ScheduleService } from './services/scheduler'
import { PlaywrightLiveRuntime } from './tasks/live-runtime'
import type { LiveRuntime } from './tasks/live-runtime'
import type { AppContext } from './app-context'
import { registerAuthRoutes } from './routes/auth'
import { registerAccountRoutes } from './routes/accounts'
import { registerTaskRoutes } from './routes/tasks'
import { registerScheduleRoutes } from './routes/schedules'
import { registerRunRoutes } from './routes/runs'
import { registerNotificationRoutes } from './routes/notifications'
import { registerSystemRoutes } from './routes/system'

export interface BuildApplicationOptions extends AppConfigOverrides {
  serveStatic?: boolean
  logger?: boolean
  masterKey?: Buffer
  liveHeadless?: boolean
  /** 测试注入的浏览器运行器；生产环境始终使用 PlaywrightLiveRuntime。 */
  liveRuntime?: LiveRuntime
}

export interface BuiltApplication {
  app: FastifyInstance
  ctx: AppContext
}

const PUBLIC_API = new Set(['/api/health', '/api/auth/status', '/api/auth/setup', '/api/auth/login'])

export async function buildApplication(options: BuildApplicationOptions = {}): Promise<BuiltApplication> {
  const config = loadConfig(options)
  fs.mkdirSync(config.dataDir, { recursive: true })
  const db = openDatabase(path.join(config.dataDir, 'rewards.db'))
  migrate(db)
  const masterKey = loadOrCreateMasterKey(config.dataDir, options.masterKey)
  const bus = new RunEventBus()

  const auth = new AuthService(db)
  const settings = new SettingsService(db)
  const accounts = new AccountsService(db, masterKey)
  ensureAccountTaskDefaults(db)
  const notifications = new NotificationService(db, masterKey)
  const liveRuntime: LiveRuntime =
    options.liveRuntime ??
    new PlaywrightLiveRuntime({
      dataDir: config.dataDir,
      accounts,
      headless: options.liveHeadless,
      desktopUrl: config.liveDesktopUrl,
    })
  const runs = new RunManager({
    db,
    bus,
    accounts,
    settings,
    liveRuntime,
    onRunFinished: (detail) => notifications.notifyRunFinished(detail),
  })
  const schedules = new ScheduleService({
    db,
    accounts,
    runs,
    onBatchChanged: (batchId) => notifications.notifyBatchIfComplete(batchId),
  })

  const ctx: AppContext = {
    config,
    db,
    masterKey,
    bus,
    auth,
    settings,
    accounts,
    runs,
    schedules,
    notifications,
    liveRuntime,
  }

  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 1_000_000,
    trustProxy: false,
  })

  await app.register(cookie)

  app.addHook('onRequest', async (request, reply) => {
    const pathname = request.url.split('?')[0] ?? '/'
    if (!pathname.startsWith('/api/')) return

    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      const origin = request.headers.origin
      if (origin) {
        let originHost = ''
        try {
          originHost = new URL(origin).host
        } catch {
          reply.code(403).send({ error: { code: 'BAD_ORIGIN', message: serverT('请求来源不合法', 'Invalid request origin') } })
          return reply
        }
        if (originHost !== request.headers.host) {
          reply.code(403).send({
            error: { code: 'BAD_ORIGIN', message: serverT('请求来源与站点不一致', 'Request origin does not match this site') },
          })
          return reply
        }
      }
    }

    if (PUBLIC_API.has(pathname)) return
    const user = ctx.auth.getSessionUser(request.cookies.rc_session)
    if (!user) {
      reply.code(401).send({ error: { code: 'UNAUTHORIZED', message: serverT('请先登录', 'Please sign in first') } })
      return reply
    }
    request.authUser = user
  })

  app.setErrorHandler((error, request, reply) => {
    if (reply.sent) return
    if (error instanceof AppError) {
      reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } })
      return
    }
    const httpError = error as { code?: string; statusCode?: number; message?: string }
    if (httpError.code === 'FST_ERR_CTP_INVALID_JSON_BODY') {
      reply.code(400).send({
        error: { code: 'INVALID_JSON', message: serverT('请求体必须是合法的 JSON', 'Request body must be valid JSON') },
      })
      return
    }
    if (httpError.statusCode && httpError.statusCode >= 400 && httpError.statusCode < 500) {
      reply.code(httpError.statusCode).send({
        error: {
          code: httpError.code ?? 'BAD_REQUEST',
          message: httpError.message ?? serverT('请求不合法', 'Invalid request'),
        },
      })
      return
    }
    console.error(`[服务端] 处理 ${request.method} ${request.url} 时发生未捕获错误：`, error)
    reply.code(500).send({
      error: { code: 'INTERNAL_ERROR', message: serverT('服务器内部错误，请稍后重试', 'Internal server error; please try again later') },
    })
  })

  registerAuthRoutes(app, ctx)
  registerAccountRoutes(app, ctx)
  registerTaskRoutes(app, ctx)
  registerScheduleRoutes(app, ctx)
  registerRunRoutes(app, ctx)
  registerNotificationRoutes(app, ctx)
  registerSystemRoutes(app, ctx)

  let servingSpa = false
  if (options.serveStatic !== false && fs.existsSync(path.join(config.webDistDir, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: config.webDistDir,
      prefix: '/',
      wildcard: false,
      index: false,
    })
    servingSpa = true
  }

  app.setNotFoundHandler((request, reply) => {
    const pathname = (request.url.split('?')[0] ?? '/').split('/')
    const isApi = pathname[1] === 'api'
    if (request.method === 'GET' && servingSpa && !isApi && pathname[1] !== 'assets') {
      return reply.type('text/html; charset=utf-8').sendFile('index.html')
    }
    return reply.code(404).send({ error: { code: 'NOT_FOUND', message: serverT('资源不存在', 'Resource not found') } })
  })

  app.addHook('onClose', async () => {
    try {
      await schedules.shutdown()
    } catch (error) {
      console.warn('[服务端] 关闭调度器时出错：', errorMessage(error))
    }
    try {
      await runs.shutdown()
    } catch (error) {
      console.warn('[服务端] 关闭运行管理器时出错：', errorMessage(error))
    }
    try {
      await liveRuntime.close()
    } catch (error) {
      console.warn('[服务端] 关闭浏览器运行时出错：', errorMessage(error))
    }
    try {
      db.close()
    } catch {
    // 重复关闭是安全的，不会产生副作用。
    }
  })

  runs.init()
  schedules.init()

  return { app, ctx }
}
