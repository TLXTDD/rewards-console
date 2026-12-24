import type { ZodType } from 'zod'
import { localizeValidationMessage, serverT } from '../i18n'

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

export function unauthorized(message = serverT('请先登录', 'Please sign in first')): AppError {
  return new AppError(401, 'UNAUTHORIZED', message)
}

export function forbidden(message = serverT('无权执行该操作', 'You are not allowed to perform this action')): AppError {
  return new AppError(403, 'FORBIDDEN', message)
}

export function notFound(message = serverT('资源不存在', 'Resource not found')): AppError {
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
    const fieldPath = issue?.path?.length ? issue.path.join('.') : ''
    const issueMessage = localizeValidationMessage(issue?.message ?? '输入不合法')
    const message = serverT(
      `${issueMessage}${fieldPath ? `（${fieldPath}）` : ''}`,
      `${issueMessage}${fieldPath ? ` (${fieldPath})` : ''}`,
    )
    throw badRequest('VALIDATION_ERROR', message)
  }
  return result.data
}

export class AbortRunError extends Error {
  constructor() {
    super(serverT('运行已取消', 'Run cancelled'))
    this.name = 'AbortRunError'
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
