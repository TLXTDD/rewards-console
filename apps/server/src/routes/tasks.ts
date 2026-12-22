import type { FastifyInstance } from 'fastify'
import type { AppContext } from '../app-context'
import { getTaskCatalog } from '../services/task-settings'

export function registerTaskRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/tasks', async () => ({ tasks: getTaskCatalog(ctx.db) }))
}
