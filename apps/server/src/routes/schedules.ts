import type { FastifyInstance } from 'fastify'
import { scheduleCreateInputSchema, scheduleUpdateInputSchema } from '@rewards-console/contracts'
import type { AppContext } from '../app-context'
import { parseInput } from '../lib/errors'

export function registerScheduleRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/schedules', async () => ctx.schedules.list())

  app.post('/api/schedules', async (request, reply) => {
    const input = parseInput(scheduleCreateInputSchema, request.body)
    const schedule = ctx.schedules.create(input)
    return reply.status(201).send(schedule)
  })

  app.patch('/api/schedules/:id', async (request) => {
    const { id } = request.params as { id: string }
    const input = parseInput(scheduleUpdateInputSchema, request.body)
    return ctx.schedules.update(id, input)
  })

  app.delete('/api/schedules/:id', async (request) => {
    const { id } = request.params as { id: string }
    ctx.schedules.delete(id)
    return { ok: true }
  })

  app.post('/api/schedules/:id/trigger', async (request) => {
    const { id } = request.params as { id: string }
    return ctx.schedules.triggerNow(id)
  })
}
