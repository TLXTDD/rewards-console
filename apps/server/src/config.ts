import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))

/** 仓库根目录：从 apps/server/src 向上定位到 rewards-console。 */
export const REPO_ROOT = path.resolve(HERE, '../../..')

export interface AppConfig {
  repoRoot: string
  dataDir: string
  port: number
  host: string
  cookieSecure: boolean
  demoDelayMs: number
  webDistDir: string
  version: string
  /** 容器/远程部署时 noVNC 登录桌面的地址；本机运行时为 null。 */
  liveDesktopUrl: string | null
}

export interface AppConfigOverrides {
  repoRoot?: string
  dataDir?: string
  port?: number
  host?: string
  cookieSecure?: boolean
  demoDelayMs?: number
  webDistDir?: string
  version?: string
  liveDesktopUrl?: string | null
}

function numberFromEnv(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback
  const n = Number(raw)
  return Number.isFinite(n) ? n : fallback
}

function readVersion(repoRoot: string): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { version?: string }
    return pkg.version ?? '0.1.0'
  } catch {
    return '0.1.0'
  }
}

function readHttpUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim()
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

export function loadConfig(overrides: AppConfigOverrides = {}): AppConfig {
  const env = process.env
  const repoRoot = overrides.repoRoot ?? REPO_ROOT
  const envDataDir = env.DATA_DIR?.trim()
  const defaultDataDir = envDataDir
    ? path.resolve(repoRoot, envDataDir)
    : path.join(repoRoot, 'data')

  return {
    repoRoot,
    dataDir: path.resolve(overrides.dataDir ?? defaultDataDir),
    port: overrides.port ?? numberFromEnv(env.PORT, 4310),
    host: overrides.host ?? env.HOST ?? '127.0.0.1',
    cookieSecure: overrides.cookieSecure ?? env.COOKIE_SECURE === 'true',
    demoDelayMs: overrides.demoDelayMs ?? numberFromEnv(env.DEMO_DELAY_MS, 220),
    webDistDir: overrides.webDistDir ?? path.join(repoRoot, 'apps/web/dist'),
    version: overrides.version ?? readVersion(repoRoot),
    liveDesktopUrl:
      overrides.liveDesktopUrl !== undefined
        ? readHttpUrl(overrides.liveDesktopUrl)
        : readHttpUrl(env.LIVE_DESKTOP_URL),
  }
}
