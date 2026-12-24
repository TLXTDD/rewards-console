import type { FastifyInstance } from 'fastify'
import {
  accountCreateInputSchema,
  accountTaskUpdateSchema,
  accountUpdateInputSchema,
} from '@rewards-console/contracts'
import type { AppContext } from '../app-context'
import { serverT } from '../i18n'
import { conflict, parseInput } from '../lib/errors'
import { getAccountTaskSettings, updateAccountTask } from '../services/task-settings'

function hasActiveRun(ctx: AppContext, accountId: string): boolean {
  const row = ctx.db
    .prepare("SELECT id FROM runs WHERE account_id = ? AND status IN ('queued','running') LIMIT 1")
    .get(accountId)
  return Boolean(row)
}

function assertNoActiveRun(ctx: AppContext, accountId: string, message: string): void {
  if (hasActiveRun(ctx, accountId)) throw conflict('ACCOUNT_BUSY', message)
}

export function registerAccountRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/accounts', async () => ctx.accounts.listDtos())

  app.post('/api/accounts', async (request, reply) => {
    const input = parseInput(accountCreateInputSchema, request.body)
    const account = ctx.accounts.create(input, ctx.settings.get().timezone)
    return reply.status(201).send(account)
  })

  app.get('/api/accounts/:id', async (request) => {
    const { id } = request.params as { id: string }
    const account = ctx.accounts.getDto(id)
    return {
      account,
      tasks: getAccountTaskSettings(ctx.db, id),
      recentRuns: ctx.runs.listRuns({ accountId: id, limit: 8 }),
    }
  })

  app.patch('/api/accounts/:id', async (request) => {
    const { id } = request.params as { id: string }
    const input = parseInput(accountUpdateInputSchema, request.body)
    return ctx.accounts.update(id, input)
  })

  app.delete('/api/accounts/:id', async (request) => {
    const { id } = request.params as { id: string }
    ctx.accounts.delete(id)
    await ctx.liveRuntime.cleanupProfile(id)
    return { ok: true }
  })

  app.post('/api/accounts/:id/connect', async (request) => {
    const { id } = request.params as { id: string }
    const account = ctx.accounts.getDto(id)
    assertNoActiveRun(ctx, id, serverT('这个账号正在运行任务，请稍候再打开登录窗口', 'This account is running tasks; wait before opening the login window'))
    const message = await ctx.liveRuntime.startLogin(account)
    return { account: ctx.accounts.getDto(id), message }
  })

  app.post('/api/accounts/:id/disconnect', async (request) => {
    const { id } = request.params as { id: string }
    assertNoActiveRun(ctx, id, serverT('这个账号正在运行任务，请先取消或等待结束', 'This account is running tasks; cancel them or wait for them to finish first'))
    return { account: ctx.accounts.disconnect(id) }
  })

  app.put('/api/accounts/:accountId/tasks/:taskId', async (request) => {
    const { accountId, taskId } = request.params as { accountId: string; taskId: string }
    const input = parseInput(accountTaskUpdateSchema, request.body ?? {})
    return updateAccountTask(ctx.db, accountId, taskId, input)
  })
}
