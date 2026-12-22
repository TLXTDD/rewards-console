import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { FastifyInstance, LightMyRequestResponse } from 'fastify'
import { isTerminalRunStatus, type AccountDto, type RunDetailDto } from '@rewards-console/contracts'
import { buildApplication, type BuildApplicationOptions } from '../src/app'
import type { AppContext } from '../src/app-context'
import { FakeLiveRuntime } from './fake-live-runtime'

export const ADMIN_PASSWORD = 'correct horse battery staple'
export const ADMIN_USERNAME = 'admin'

export interface TestApp {
  app: FastifyInstance
  ctx: AppContext
  dataDir: string
  runtime: FakeLiveRuntime
  close: () => Promise<void>
}

export async function createTestApp(
  overrides: BuildApplicationOptions & { fakeDelayMs?: number } = {},
): Promise<TestApp> {
  const { fakeDelayMs = 1, ...buildOverrides } = overrides
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'rewards-console-test-'))
  const runtime = new FakeLiveRuntime(fakeDelayMs)
  const built = await buildApplication({
    dataDir,
    serveStatic: false,
    ...buildOverrides,
    liveRuntime: runtime,
  })
  runtime.bindAccounts(built.ctx.accounts)
  return {
    ...built,
    dataDir,
    runtime,
    close: async () => {
      await built.app.close().catch(() => undefined)
      await rm(dataDir, { recursive: true, force: true }).catch(() => undefined)
    },
  }
}

export function cookieFromResponse(response: LightMyRequestResponse): string {
  const rawHeader = response.headers['set-cookie']
  const raw = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader
  if (!raw) throw new Error('Response did not set a session cookie')
  return raw.split(';')[0]!
}

export async function setupAdmin(app: FastifyInstance): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/setup',
    payload: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
  })
  if (response.statusCode !== 201) {
    throw new Error(`Admin setup failed: ${response.statusCode} ${response.body}`)
  }
  return cookieFromResponse(response)
}

export interface TestClient {
  get: (url: string) => Promise<LightMyRequestResponse>
  post: (url: string, payload?: unknown) => Promise<LightMyRequestResponse>
  patch: (url: string, payload?: unknown) => Promise<LightMyRequestResponse>
  put: (url: string, payload?: unknown) => Promise<LightMyRequestResponse>
  del: (url: string) => Promise<LightMyRequestResponse>
}

export function clientFor(app: FastifyInstance, cookie: string): TestClient {
  const headers = { cookie }
  return {
    get: (url) => app.inject({ method: 'GET', url, headers }),
    post: (url, payload) =>
      app.inject({ method: 'POST', url, headers, ...(payload === undefined ? {} : { payload: payload as object }) }),
    patch: (url, payload) =>
      app.inject({ method: 'PATCH', url, headers, ...(payload === undefined ? {} : { payload: payload as object }) }),
    put: (url, payload) =>
      app.inject({ method: 'PUT', url, headers, ...(payload === undefined ? {} : { payload: payload as object }) }),
    del: (url) => app.inject({ method: 'DELETE', url, headers }),
  }
}

export async function createAccount(
  client: TestClient,
  input: Record<string, unknown> = {},
): Promise<AccountDto> {
  const response = await client.post('/api/accounts', {
    name: '测试账号',
    email: `test-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`,
    ...input,
  })
  if (response.statusCode !== 201) throw new Error(`createAccount failed: ${response.statusCode} ${response.body}`)
  return response.json<AccountDto>()
}

export async function connectAccount(client: TestClient, accountId: string): Promise<AccountDto> {
  const response = await client.post(`/api/accounts/${accountId}/connect`)
  if (response.statusCode !== 200) throw new Error(`connectAccount failed: ${response.statusCode} ${response.body}`)
  return response.json<{ account: AccountDto }>().account
}

export async function waitForRun(ctx: AppContext, runId: string, timeoutMs = 4000): Promise<RunDetailDto> {
  const deadline = Date.now() + timeoutMs
  let detail = ctx.runs.getDetail(runId)
  while (!isTerminalRunStatus(detail.run.status) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    detail = ctx.runs.getDetail(runId)
  }
  if (!isTerminalRunStatus(detail.run.status)) {
    throw new Error(`Run ${runId} did not finish in ${timeoutMs}ms (status=${detail.run.status})`)
  }
  return detail
}

export async function waitFor(predicate: () => boolean, timeoutMs = 4000, intervalMs = 10): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`condition not met in ${timeoutMs}ms`)
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
}
