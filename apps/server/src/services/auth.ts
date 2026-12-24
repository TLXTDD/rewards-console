import { serverT } from '../i18n'
import type { Db } from '../db/database'
import { AppError, conflict } from '../lib/errors'
import { hashPassword, hashToken, newId, randomToken, verifyPassword } from '../lib/crypto'
import { nowIso } from '../lib/time'

export interface AuthUser {
  id: string
  username: string
}

interface UserRow {
  id: string
  username: string
  password_hash: string
  created_at: string
  updated_at: string
}

interface SessionUserRow extends UserRow {
  token_hash: string
  expires_at: string
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const MAX_LOGIN_FAILURES = 5
const LOGIN_COOLDOWN_MS = 60_000

export class AuthService {
  private readonly failures = new Map<string, { count: number; blockedUntil: number }>()

  constructor(private readonly db: Db) {}

  setupRequired(): boolean {
    return this.userCount() === 0
  }

  userCount(): number {
    return (this.db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }).count
  }

  private getUserByUsername(username: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username) as
      | UserRow
      | undefined
  }

  getUserById(userId: string): AuthUser | null {
    const row = this.db.prepare('SELECT id, username FROM users WHERE id = ?').get(userId) as
      | Pick<UserRow, 'id' | 'username'>
      | undefined
    return row ?? null
  }

  setup(username: string, password: string): { user: AuthUser; token: string } {
    if (!this.setupRequired()) {
      throw conflict('SETUP_COMPLETE', serverT('管理员已经初始化过，请直接登录', 'The administrator has already been set up; please sign in'))
    }
    const now = nowIso()
    const id = newId('usr')
    const row: UserRow = {
      id,
      username,
      password_hash: hashPassword(password),
      created_at: now,
      updated_at: now,
    }
    this.db
      .prepare('INSERT INTO users (id, username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(row.id, row.username, row.password_hash, row.created_at, row.updated_at)
    const token = this.createSession(id)
    return { user: { id, username }, token }
  }

  login(username: string, password: string, ip = 'local'): { user: AuthUser; token: string } {
    const key = `${ip}|${username.toLowerCase()}`
    const now = Date.now()
    const failure = this.failures.get(key)
    if (failure && failure.blockedUntil > now) {
      const seconds = Math.ceil((failure.blockedUntil - now) / 1000)
      throw new AppError(
        429,
        'LOGIN_THROTTLED',
        serverT(`尝试次数过多，请在 ${seconds} 秒后再试`, `Too many attempts; please try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`),
      )
    }
    if (failure && failure.blockedUntil > 0 && failure.blockedUntil <= now) this.failures.delete(key)

    const row = this.getUserByUsername(username)
    if (!row || !verifyPassword(password, row.password_hash)) {
      const current = this.failures.get(key) ?? { count: 0, blockedUntil: 0 }
      current.count += 1
      if (current.count >= MAX_LOGIN_FAILURES) {
        current.blockedUntil = now + LOGIN_COOLDOWN_MS
        current.count = 0
      }
      this.failures.set(key, current)
      throw new AppError(401, 'INVALID_CREDENTIALS', serverT('用户名或密码不正确', 'Incorrect username or password'))
    }
    this.failures.delete(key)
    const token = this.createSession(row.id)
    return { user: { id: row.id, username: row.username }, token }
  }

  createSession(userId: string): string {
    const token = randomToken(32)
    const now = new Date()
    this.db
      .prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)')
      .run(
        hashToken(token),
        userId,
        now.toISOString(),
        new Date(now.getTime() + SESSION_TTL_MS).toISOString(),
        now.toISOString(),
      )
    return token
  }

  getSessionUser(token: string | undefined | null): AuthUser | null {
    if (!token) return null
    const tokenHash = hashToken(token)
    const row = this.db
      .prepare(
        `SELECT u.id, u.username, u.password_hash, u.created_at, u.updated_at, s.token_hash, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as SessionUserRow | undefined
    if (!row) return null
    if (Date.parse(row.expires_at) <= Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash)
      return null
    }
    this.db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(nowIso(), tokenHash)
    return { id: row.id, username: row.username }
  }

  revokeSession(token: string | undefined | null): void {
    if (!token) return
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
  }

  deleteSessionsForUser(userId: string): void {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId)
  }

  changePassword(userId: string, currentPassword: string, newPassword: string): void {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined
    if (!row) throw new AppError(401, 'UNAUTHORIZED', serverT('请先登录', 'Please sign in first'))
    if (!verifyPassword(currentPassword, row.password_hash)) {
      throw new AppError(400, 'INVALID_PASSWORD', serverT('当前密码不正确', 'Current password is incorrect'))
    }
    this.db
      .prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(hashPassword(newPassword), nowIso(), userId)
  }

  cleanupExpiredSessions(): number {
    return this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso()).changes
  }
}
