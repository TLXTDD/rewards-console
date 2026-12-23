import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'

export type Db = InstanceType<typeof Database>

export const SCHEMA_VERSION = 2

const V1_SCHEMA = `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT
);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  locale TEXT NOT NULL DEFAULT 'zh-CN',
  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  password_enc TEXT,
  totp_secret_enc TEXT,
  notes TEXT NOT NULL DEFAULT '',
  session_state TEXT NOT NULL DEFAULT 'unlinked' CHECK (session_state IN ('unlinked','connected','needs_human','expired')),
  session_message TEXT NOT NULL DEFAULT '',
  session_checked_at TEXT,
  last_run_at TEXT,
  points INTEGER NOT NULL DEFAULT 0,
  lifetime_points INTEGER NOT NULL DEFAULT 0,
  points_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_accounts_email ON accounts(email);

CREATE TABLE account_tasks (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  config_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_id, task_id)
);

CREATE TABLE schedules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cron_expr TEXT NOT NULL,
  timezone TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  account_ids_json TEXT NOT NULL DEFAULT '[]',
  task_ids_json TEXT NOT NULL DEFAULT '[]',
  last_run_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('manual','schedule','retry')),
  status TEXT NOT NULL,
  schedule_id TEXT REFERENCES schedules(id) ON DELETE SET NULL,
  task_ids_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  error TEXT,
  summary TEXT,
  needs_human_reason TEXT
);
CREATE INDEX idx_runs_account_created ON runs(account_id, created_at);
CREATE INDEX idx_runs_status_created ON runs(status, created_at);

CREATE TABLE run_steps (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  task_name TEXT NOT NULL,
  position INTEGER NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  message TEXT NOT NULL DEFAULT '',
  detail_json TEXT,
  UNIQUE (run_id, position)
);
CREATE INDEX idx_run_steps_run ON run_steps(run_id, position);

CREATE TABLE logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  ts TEXT NOT NULL,
  level TEXT NOT NULL,
  message TEXT NOT NULL,
  data_json TEXT
);
CREATE INDEX idx_logs_run_id ON logs(run_id, id);

CREATE TABLE points_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  captured_at TEXT NOT NULL,
  available INTEGER NOT NULL,
  lifetime INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'run'
);
CREATE INDEX idx_points_account_time ON points_snapshots(account_id, captured_at);

CREATE TABLE completions (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  day_key TEXT NOT NULL,
  status TEXT NOT NULL,
  run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (account_id, task_id, day_key)
);

CREATE TABLE notification_channels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  events_json TEXT NOT NULL DEFAULT '[]',
  config_enc TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

const V2_MIGRATION = `
CREATE TABLE run_batches (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('manual','schedule')),
  schedule_id TEXT REFERENCES schedules(id) ON DELETE SET NULL,
  name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  completed_at TEXT,
  notified_at TEXT
);
CREATE INDEX idx_run_batches_created ON run_batches(created_at);

CREATE TABLE scheduled_account_runs (
  id TEXT PRIMARY KEY,
  schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
  batch_id TEXT NOT NULL REFERENCES run_batches(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  run_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','triggered','skipped','cancelled')),
  run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
  reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_scheduled_account_runs_due ON scheduled_account_runs(status, run_at);
CREATE INDEX idx_scheduled_account_runs_batch ON scheduled_account_runs(batch_id);
CREATE INDEX idx_scheduled_account_runs_schedule ON scheduled_account_runs(schedule_id);

ALTER TABLE schedules ADD COLUMN random_window_seconds INTEGER NOT NULL DEFAULT 1800;
ALTER TABLE schedules ADD COLUMN random_seed TEXT NOT NULL DEFAULT '';
UPDATE schedules SET random_seed = lower(hex(randomblob(16))) WHERE random_seed = '';

ALTER TABLE runs ADD COLUMN batch_id TEXT REFERENCES run_batches(id) ON DELETE SET NULL;
CREATE INDEX idx_runs_batch ON runs(batch_id);
`

export function openDatabase(filename: string): Db {
  if (filename !== ':memory:') {
    fs.mkdirSync(path.dirname(filename), { recursive: true })
  }
  const db = new Database(filename)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  return db
}

export function migrate(db: Db): number {
  let current = Number(db.pragma('user_version', { simple: true }) ?? 0)
  if (current === 0) {
    const run = db.transaction(() => {
      db.exec(V1_SCHEMA)
      db.pragma('user_version = 1')
    })
    run()
    current = 1
  }
  if (current === 1) {
    const run = db.transaction(() => {
      db.exec(V2_MIGRATION)
      db.pragma('user_version = 2')
    })
    run()
    current = 2
  }
  if (current > SCHEMA_VERSION) {
    throw new Error(`数据库结构版本 ${current} 高于当前应用支持的版本（${SCHEMA_VERSION}）`)
  }
  return current
}

export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}
