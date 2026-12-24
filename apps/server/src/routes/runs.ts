import type { FastifyInstance } from 'fastify'
import {
  RUN_STATUSES,
  isTerminalRunStatus,
  runBatchCreateInputSchema,
  runCreateInputSchema,
  type RunStatus,
  type RunStreamPayload,
} from '@rewards-console/contracts'
import type { AppContext } from '../app-context'
import { serverT } from '../i18n'
import { badRequest, parseInput } from '../lib/errors'
import { nowIso } from '../lib/time'

function parseStatus(raw: string | undefined): RunStatus | undefined {
  if (!raw) return undefined
  if (!(RUN_STATUSES as readonly string[]).includes(raw)) {
    throw badRequest('INVALID_STATUS', serverT('未知的运行状态', 'Unknown run status'))
  }
  return raw as RunStatus
}

function writeSse(raw: NodeJS.WritableStream, event: string, payload: unknown): void {
  raw.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
}

export function registerRunRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/runs', async (request) => {
    const query = request.query as { accountId?: string; status?: string; limit?: string }
    const status = parseStatus(query.status)
    const limitNumber = query.limit ? Number(query.limit) : undefined
    return ctx.runs.listRuns({
      accountId: query.accountId || undefined,
      status,
      limit: limitNumber !== undefined && Number.isFinite(limitNumber) ? limitNumber : undefined,
    })
  })

  app.post('/api/runs', async (request, reply) => {
    const input = parseInput(runCreateInputSchema, request.body)
    const run = ctx.runs.enqueue({ accountId: input.accountId, taskIds: input.taskIds, trigger: 'manual' })
    return reply.status(201).send(run)
  })

  app.post('/api/runs/batch', async (request, reply) => {
    const input = parseInput(runBatchCreateInputSchema, request.body)
    const result = ctx.runs.enqueueBatch({
      accountIds: input.accountIds,
      taskIds: input.taskIds,
      name: serverT('立即运行', 'Run now'),
    })
    return reply.status(201).send(result)
  })

  app.get('/api/runs/:id', async (request) => {
    const { id } = request.params as { id: string }
    return ctx.runs.getDetail(id)
  })

  app.post('/api/runs/:id/cancel', async (request) => {
    const { id } = request.params as { id: string }
    return ctx.runs.cancelRun(id)
  })

  app.post('/api/runs/:id/retry', async (request, reply) => {
    const { id } = request.params as { id: string }
    return reply.status(201).send(ctx.runs.retryRun(id))
  })

  app.get('/api/runs/:id/stream', (request, reply) => {
    const { id } = request.params as { id: string }
    // 先校验运行是否存在，再接管响应并开始推送 SSE。
    ctx.runs.getDetail(id)

    reply.hijack()
    const res = reply.raw
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.write('retry: 3000\n\n')

    let closed = false
    let heartbeat: NodeJS.Timeout | undefined
    let unsubscribe: (() => void) | undefined

    const cleanup = (): void => {
      if (closed) return
      closed = true
      unsubscribe?.()
      if (heartbeat) clearInterval(heartbeat)
      if (!res.writableEnded) res.end()
    }

    const snapshot = (): RunStreamPayload => ({
      ...ctx.runs.getDetail(id),
      generatedAt: nowIso(),
    })

    const push = (eventName: string): void => {
      if (closed) return
      const payload = snapshot()
      writeSse(res, eventName, payload)
      if (isTerminalRunStatus(payload.run.status)) {
        writeSse(res, 'done', payload)
        cleanup()
      }
    }

    unsubscribe = ctx.bus.subscribe(id, () => {
      try {
        push('update')
      } catch {
        cleanup()
      }
    })
    heartbeat = setInterval(() => {
      if (!closed) res.write(': keep-alive\n\n')
    }, 15_000)
    heartbeat.unref?.()

    request.raw.on('close', () => {
      if (closed) return
      closed = true
      unsubscribe?.()
      if (heartbeat) clearInterval(heartbeat)
    })

    try {
      push('snapshot')
    } catch {
      cleanup()
    }
  })
}
