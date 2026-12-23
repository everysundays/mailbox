import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { importLegacyFiles, importLeftFile, isLeftBehind } from "./legacy"
import { SHARED_RULES_SCHEMA, hasAccountRules, takeAccountRules } from "./rules"

const DATA_DIR_MODE = 0o700
const DATABASE_FILE = "mailbox.sqlite"
const BUSY_TIMEOUT_MS = 10_000
const READ_TIMEOUT_MS = 1000
const WAL_MODE = "wal"
const SQLITE_BUSY = 5
const ONE_DATABASE_VERSION = 1
const SHARED_RULES_VERSION = 2
const LOW_PRIORITY_VERSION = 3

const LOW_PRIORITY_SCHEMA = `
CREATE TABLE IF NOT EXISTS low_priority_senders (sender_id TEXT PRIMARY KEY);
`

const SCHEMA = `
CREATE TABLE accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL UNIQUE
);
CREATE TABLE unmoved_files (account_id TEXT PRIMARY KEY);
CREATE TABLE messages (
  account INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  sender TEXT NOT NULL,
  subject TEXT NOT NULL,
  labels TEXT NOT NULL,
  snippet TEXT NOT NULL,
  list_unsubscribe TEXT NOT NULL,
  list_unsubscribe_post TEXT NOT NULL DEFAULT '',
  date INTEGER NOT NULL,
  PRIMARY KEY (account, id)
);
CREATE INDEX messages_date ON messages (account, date);
CREATE TABLE fetch_queue (
  position INTEGER PRIMARY KEY,
  account INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  gone INTEGER NOT NULL DEFAULT 0,
  UNIQUE (account, message_id)
);
CREATE TABLE meta (
  account INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (account, key)
);
CREATE TABLE sender_rules (
  account INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL,
  rule TEXT NOT NULL,
  PRIMARY KEY (account, sender_id)
);
CREATE TABLE unsubscribes (
  account INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL,
  state TEXT NOT NULL,
  at INTEGER NOT NULL,
  reason TEXT,
  PRIMARY KEY (account, sender_id)
);
CREATE TABLE command_log (
  id INTEGER PRIMARY KEY,
  account INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  time INTEGER NOT NULL,
  command TEXT NOT NULL,
  count INTEGER NOT NULL,
  result TEXT NOT NULL,
  cause TEXT,
  ordered_by TEXT
);
CREATE INDEX command_log_account ON command_log (account);
`

export function databasePath(dataDir: string) {
  return path.join(dataDir, DATABASE_FILE)
}

export function inTransaction<T>(db: DatabaseSync, work: () => T) {
  db.exec("BEGIN IMMEDIATE")
  try {
    const result = work()
    db.exec("COMMIT")
    return result
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK")
    throw error
  }
}

function useWriteAheadLog(db: DatabaseSync) {
  const { journal_mode } = db.prepare("PRAGMA journal_mode").get() as {
    journal_mode: string
  }
  if (journal_mode === WAL_MODE) return
  try {
    db.exec(`PRAGMA journal_mode = ${WAL_MODE}`)
  } catch (error) {
    if ((error as { errcode?: number }).errcode !== SQLITE_BUSY) throw error
  }
}

function schemaVersion(db: DatabaseSync) {
  const { user_version } = db.prepare("PRAGMA user_version").get() as {
    user_version: number
  }
  return user_version
}

export function isPrepared(db: DatabaseSync) {
  return schemaVersion(db) >= SHARED_RULES_VERSION
}

function prepare(db: DatabaseSync, dataDir: string) {
  inTransaction(db, () => {
    if (schemaVersion(db) < ONE_DATABASE_VERSION) {
      db.exec(SCHEMA)
      importLegacyFiles(db, dataDir)
    }
    if (!isPrepared(db)) db.exec(SHARED_RULES_SCHEMA)
    db.exec(LOW_PRIORITY_SCHEMA)
    takeAccountRules(db)
    db.exec(`PRAGMA user_version = ${LOW_PRIORITY_VERSION}`)
  })
}

export function openDatabase(dataDir: string) {
  mkdirSync(dataDir, { recursive: true, mode: DATA_DIR_MODE })
  const db = new DatabaseSync(databasePath(dataDir), {
    timeout: BUSY_TIMEOUT_MS,
  })
  try {
    useWriteAheadLog(db)
    db.exec("PRAGMA secure_delete = ON")
    if (schemaVersion(db) < LOW_PRIORITY_VERSION || hasAccountRules(db)) prepare(db, dataDir)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export function openReadOnlyDatabase(dataDir: string) {
  return new DatabaseSync(databasePath(dataDir), {
    readOnly: true,
    timeout: READ_TIMEOUT_MS,
  })
}

export function openAccountDatabase(dataDir: string, accountId: string) {
  const db = openDatabase(dataDir)
  try {
    if (isLeftBehind(db, accountId))
      inTransaction(db, () => importLeftFile(db, dataDir, accountId))
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export function forgetDeletedPages(db: DatabaseSync) {
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)")
}
