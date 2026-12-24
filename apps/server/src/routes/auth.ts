import type { FastifyInstance, FastifyReply } from 'fastify'
import { changePasswordInputSchema, loginInputSchema, setupInputSchema } from '@rewards-console/contracts'
import type { AppContext } from '../app-context'
import { serverT } from '../i18n'
import { parseInput } from '../lib/errors'
import { conflict } from '../lib/errors'

const COOKIE_NAME = 'rc_session'
const COOKIE_MAX_AGE_SECONDS = 7 * 24 * 60 * 60

function setSessionCookie(reply: FastifyReply, ctx: AppContext, token: string): void {
  reply.setCookie(COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: ctx.config.cookieSecure,
    maxAge: COOKIE_MAX_AGE_SECONDS,
  })
}

export function registerAuthRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/auth/status', async (request) => {
    const setupRequired = ctx.auth.setupRequired()
    if (setupRequired) return { setupRequired: true, authenticated: false }
    const user = ctx.auth.getSessionUser(request.cookies[COOKIE_NAME])
    return {
      setupRequired: false,
      authenticated: Boolean(user),
      ...(user ? { user: { username: user.username } } : {}),
    }
  })

  app.post('/api/auth/setup', async (request, reply) => {
    if (!ctx.auth.setupRequired()) {
      throw conflict('SETUP_COMPLETE', serverT('管理员已经初始化过，请直接登录', 'The administrator has already been set up; please sign in'))
    }
    const input = parseInput(setupInputSchema, request.body)
    const { user, token } = ctx.auth.setup(input.username, input.password)
    setSessionCookie(reply, ctx, token)
    return reply.status(201).send({ username: user.username })
  })

  app.post('/api/auth/login', async (request, reply) => {
    if (ctx.auth.setupRequired()) {
      throw conflict('SETUP_REQUIRED', serverT('请先初始化管理员账号', 'Please initialize the administrator account first'))
    }
    const input = parseInput(loginInputSchema, request.body)
    const { user, token } = ctx.auth.login(input.username, input.password, request.ip)
    setSessionCookie(reply, ctx, token)
    return { username: user.username }
  })

  app.post('/api/auth/logout', async (request, reply) => {
    ctx.auth.revokeSession(request.cookies[COOKIE_NAME])
    reply.clearCookie(COOKIE_NAME, { path: '/' })
    return { ok: true }
  })

  app.post('/api/auth/password', async (request, reply) => {
    if (!request.authUser) throw conflict('UNAUTHORIZED', serverT('请先登录', 'Please sign in first'))
    const input = parseInput(changePasswordInputSchema, request.body)
    ctx.auth.changePassword(request.authUser.id, input.currentPassword, input.newPassword)
    ctx.auth.deleteSessionsForUser(request.authUser.id)
    const token = ctx.auth.createSession(request.authUser.id)
    setSessionCookie(reply, ctx, token)
    return { ok: true }
  })
}
