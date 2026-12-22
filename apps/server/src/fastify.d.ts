import type { AuthUser } from './services/auth'

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser
  }
}

export {}
