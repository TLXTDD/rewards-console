import type { ZodType } from 'zod'

export class AppError extends Error {
  readonly statusCode: number
  readonly code: string

  constructor(statusCode: number, code: string, message: string) {
    super(message)
    this.name = 'AppError'
    this.statusCode = statusCode
    this.code = code
  }
}

export function badRequest(code: string, message: string): AppError {
  return new AppError(400, code, message)
}

export function unauthorized(message = '请先登录'): AppError {
  return new AppError(401, 'UNAUTHORIZED', message)
}

export function forbidden(message = '无权执行该操作'): AppError {
  return new AppError(403, 'FORBIDDEN', message)
}

export function notFound(message = '资源不存在'): AppError {
  return new AppError(404, 'NOT_FOUND', message)
}

export function conflict(code: string, message: string): AppError {
  return new AppError(409, code, message)
}

/**
 * 使用 Zod schema 解析不可信的 JSON 数据。
 * 校验失败时抛出面向用户的 400 AppError，只带出第一个问题，避免暴露完整的问题树。
 */
export function parseInput<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input)
  if (!result.success) {
    const issue = result.error.issues[0]
    const pathLabel = issue?.path?.length ? `（${issue.path.join('.')}）` : ''
    throw badRequest('VALIDATION_ERROR', `${issue?.message ?? '输入不合法'}${pathLabel}`)
  }
  return result.data
}

export class AbortRunError extends Error {
  constructor() {
    super('运行已取消')
    this.name = 'AbortRunError'
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
