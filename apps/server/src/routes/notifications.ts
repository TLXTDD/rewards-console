import type { FastifyInstance } from 'fastify'
import { notificationCreateInputSchema, notificationUpdateInputSchema } from '@rewards-console/contracts'
import type { AppContext } from '../app-context'
import { serverT } from '../i18n'
import { parseInput } from '../lib/errors'

export function registerNotificationRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/notifications', async () => ctx.notifications.list())

  app.post('/api/notifications', async (request, reply) => {
    const input = parseInput(notificationCreateInputSchema, request.body)
    return reply.status(201).send(ctx.notifications.create(input))
  })

  app.patch('/api/notifications/:id', async (request) => {
    const { id } = request.params as { id: string }
    const input = parseInput(notificationUpdateInputSchema, request.body)
    return ctx.notifications.update(id, input)
  })

  app.delete('/api/notifications/:id', async (request) => {
    const { id } = request.params as { id: string }
    ctx.notifications.delete(id)
    return { ok: true }
  })

  app.post('/api/notifications/:id/test', async (request) => {
    const { id } = request.params as { id: string }
    await ctx.notifications.test(id)
    return { ok: true, message: serverT('测试通知已发送', 'Test notification sent') }
  })
}
