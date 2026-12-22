import type { AppConfig } from './config'
import type { Db } from './db/database'
import type { RunEventBus } from './lib/event-bus'
import type { AccountsService } from './services/accounts'
import type { AuthService } from './services/auth'
import type { NotificationService } from './services/notifications'
import type { RunManager } from './services/runs'
import type { ScheduleService } from './services/scheduler'
import type { SettingsService } from './services/settings'
import type { LiveRuntime } from './tasks/live-runtime'

export interface AppContext {
  config: AppConfig
  db: Db
  masterKey: Buffer
  bus: RunEventBus
  auth: AuthService
  settings: SettingsService
  accounts: AccountsService
  runs: RunManager
  schedules: ScheduleService
  notifications: NotificationService
  liveRuntime: LiveRuntime
}
