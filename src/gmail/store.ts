import { existsSync, mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import type { GmailMessage } from "./api"
import type { UnsubscribeStatus } from "@/unsubscribe/model"

const DATA_DIR_MODE = 0o700
const DATABASE_EXTENSION = ".sqlite"
const DATABASE_FILE_SUFFIXES = ["", "-wal", "-shm"]
const HISTORY_ID_KEY = "history_id"
const AUTH_ERROR_KEY = "auth_error"
const SYNC_ERROR_KEY = "sync_error"
const LAST_SYNC_KEY = "last_sync_at"
const HEARTBEAT_KEY = "heartbeat_at"
const BUSY_TIMEOUT_MS = 10_000
const READ_TIMEOUT_MS = 1000
const WAL_MODE = "wal"
const SQLITE_BUSY = 5

export interface StoredMessage {
  id: string
  threadId: string
  sender: string
  subject: string
  labels: string[]
  snippet: string
  listUnsubscribe: string
  listUnsubscribePost: string
  date: number
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  sender TEXT NOT NULL,
  subject TEXT NOT NULL,
  labels TEXT NOT NULL,
  snippet TEXT NOT NULL,
  list_unsubscribe TEXT NOT NULL,
  date INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_date ON messages (date);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sender_rules (sender_id TEXT PRIMARY KEY, rule TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS unsubscribes (
  sender_id TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  at INTEGER NOT NULL,
  reason TEXT
);
CREATE TABLE IF NOT EXISTS command_log (
  time INTEGER NOT NULL,
  account_id TEXT NOT NULL,
  command TEXT NOT NULL,
  count INTEGER NOT NULL,
  result TEXT NOT NULL,
  cause TEXT
);
`

const ADDED_COLUMNS = [
  { table: "messages", column: "list_unsubscribe_post", definition: "TEXT NOT NULL DEFAULT ''" },
  { table: "command_log", column: "ordered_by", definition: "TEXT" },
]

export type CommandOrigin = "worker" | "page"

export interface CommandEntry {
  time: number
  accountId: string
  command: string
  count: number
  result: "ok" | "failed"
  cause?: string
  orderedBy?: CommandOrigin
}

interface CommandRow {
  time: number
  account_id: string
  command: string
  count: number
  result: CommandEntry["result"]
  cause: string | null
  ordered_by: CommandOrigin | null
}

interface MessageRow {
  id: string
  thread_id: string
  sender: string
  subject: string
  labels: string
  snippet: string
  list_unsubscribe: string
  list_unsubscribe_post: string
  date: number
}

interface UnsubscribeRow {
  sender_id: string
  state: UnsubscribeStatus["state"]
  at: number
  reason: UnsubscribeStatus["reason"] | null
}

export function headerValue(message: GmailMessage, name: string) {
  const lower = name.toLowerCase()
  return (
    message.headers.find((header) => header.name.toLowerCase() === lower)
      ?.value ?? ""
  )
}

export function toStoredMessage(message: GmailMessage): StoredMessage {
  return {
    id: message.id,
    threadId: message.threadId,
    sender: headerValue(message, "From"),
    subject: headerValue(message, "Subject"),
    labels: message.labelIds,
    snippet: message.snippet,
    listUnsubscribe: headerValue(message, "List-Unsubscribe"),
    listUnsubscribePost: headerValue(message, "List-Unsubscribe-Post"),
    date: Number(message.internalDate),
  }
}

function fromRow(row: MessageRow): StoredMessage {
  return {
    id: row.id,
    threadId: row.thread_id,
    sender: row.sender,
    subject: row.subject,
    labels: JSON.parse(row.labels) as string[],
    snippet: row.snippet,
    listUnsubscribe: row.list_unsubscribe,
    listUnsubscribePost: row.list_unsubscribe_post,
    date: row.date,
  }
}

export function databasePath(dataDir: string, accountId: string) {
  return path.join(dataDir, `${accountId}${DATABASE_EXTENSION}`)
}

export function databaseFiles(dataDir: string, accountId: string) {
  const file = databasePath(dataDir, accountId)
  return DATABASE_FILE_SUFFIXES.map((suffix) => `${file}${suffix}`)
}

export class AccountStore {
  private readonly db: DatabaseSync

  constructor(dataDir: string, accountId: string, readOnly = false) {
    if (readOnly) {
      this.db = new DatabaseSync(databasePath(dataDir, accountId), {
        readOnly,
        timeout: READ_TIMEOUT_MS,
      })
      return
    }
    mkdirSync(dataDir, { recursive: true, mode: DATA_DIR_MODE })
    this.db = new DatabaseSync(databasePath(dataDir, accountId), {
      timeout: BUSY_TIMEOUT_MS,
    })
    this.useWriteAheadLog()
    this.prepareSchema()
  }

  private prepareSchema() {
    this.db.exec("BEGIN IMMEDIATE")
    try {
      this.db.exec(SCHEMA)
      this.addMissingColumns()
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  private useWriteAheadLog() {
    const { journal_mode } = this.db.prepare("PRAGMA journal_mode").get() as {
      journal_mode: string
    }
    if (journal_mode === WAL_MODE) return
    try {
      this.db.exec(`PRAGMA journal_mode = ${WAL_MODE}`)
    } catch (error) {
      if ((error as { errcode?: number }).errcode !== SQLITE_BUSY) throw error
    }
  }

  private addMissingColumns() {
    ADDED_COLUMNS.forEach(({ table, column, definition }) => {
      const columns = this.db.prepare(`PRAGMA table_info(${table})`).all() as unknown as Array<{ name: string }>
      if (columns.some((c) => c.name === column)) return
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
    })
  }

  close() {
    this.db.close()
  }

  upsertMessage(message: StoredMessage) {
    this.db
      .prepare(
        `INSERT INTO messages (id, thread_id, sender, subject, labels, snippet, list_unsubscribe, list_unsubscribe_post, date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET thread_id = excluded.thread_id, sender = excluded.sender,
           subject = excluded.subject, labels = excluded.labels, snippet = excluded.snippet,
           list_unsubscribe = excluded.list_unsubscribe,
           list_unsubscribe_post = excluded.list_unsubscribe_post, date = excluded.date`
      )
      .run(
        message.id,
        message.threadId,
        message.sender,
        message.subject,
        JSON.stringify(message.labels),
        message.snippet,
        message.listUnsubscribe,
        message.listUnsubscribePost,
        message.date
      )
  }

  deleteMessage(id: string) {
    this.db.prepare("DELETE FROM messages WHERE id = ?").run(id)
  }

  clearMessages() {
    this.db.exec("DELETE FROM messages")
  }

  messagesSince(since: number): StoredMessage[] {
    const rows = this.db
      .prepare("SELECT * FROM messages WHERE date >= ? ORDER BY date DESC")
      .all(since) as unknown as MessageRow[]
    return rows.map(fromRow)
  }

  senderRules(): Map<string, string> {
    const rows = this.db
      .prepare("SELECT sender_id, rule FROM sender_rules")
      .all() as unknown as Array<{ sender_id: string; rule: string }>
    return new Map(rows.map((row) => [row.sender_id, row.rule]))
  }

  deleteSenderRule(senderId: string) {
    this.db.prepare("DELETE FROM sender_rules WHERE sender_id = ?").run(senderId)
  }

  setSenderRule(senderId: string, rule: string) {
    this.db
      .prepare(
        "INSERT INTO sender_rules (sender_id, rule) VALUES (?, ?) ON CONFLICT(sender_id) DO UPDATE SET rule = excluded.rule"
      )
      .run(senderId, rule)
  }

  unsubscribeStatuses(): Map<string, UnsubscribeStatus> {
    const rows = this.db
      .prepare("SELECT sender_id, state, at, reason FROM unsubscribes")
      .all() as unknown as Array<UnsubscribeRow>
    return new Map(
      rows.map((row) => [
        row.sender_id,
        row.reason ? { state: row.state, at: row.at, reason: row.reason } : { state: row.state, at: row.at },
      ])
    )
  }

  setUnsubscribeStatus(senderId: string, status: UnsubscribeStatus) {
    this.db
      .prepare(
        `INSERT INTO unsubscribes (sender_id, state, at, reason) VALUES (?, ?, ?, ?)
         ON CONFLICT(sender_id) DO UPDATE SET state = excluded.state, at = excluded.at, reason = excluded.reason`
      )
      .run(senderId, status.state, status.at, status.reason ?? null)
  }

  newestMessageDate(): number | undefined {
    const row = this.db
      .prepare("SELECT MAX(date) AS newest FROM messages")
      .get() as {
      newest: number | null
    }
    return row.newest ?? undefined
  }

  messageById(id: string): StoredMessage | undefined {
    const row = this.db
      .prepare("SELECT * FROM messages WHERE id = ?")
      .get(id) as unknown as MessageRow | undefined
    return row ? fromRow(row) : undefined
  }

  logCommand(entry: CommandEntry) {
    this.db
      .prepare(
        "INSERT INTO command_log (time, account_id, command, count, result, cause, ordered_by) VALUES (?, ?, ?, ?, ?, ?, ?)"
      )
      .run(
        entry.time,
        entry.accountId,
        entry.command,
        entry.count,
        entry.result,
        entry.cause ?? null,
        entry.orderedBy ?? null
      )
  }

  commandLog(): CommandEntry[] {
    const rows = this.db
      .prepare("SELECT * FROM command_log ORDER BY rowid")
      .all() as unknown as CommandRow[]
    return rows.map((row) => ({
      time: row.time,
      accountId: row.account_id,
      command: row.command,
      count: row.count,
      result: row.result,
      ...(row.cause === null ? {} : { cause: row.cause }),
      ...(row.ordered_by === null ? {} : { orderedBy: row.ordered_by }),
    }))
  }

  metaByPrefix(prefix: string): Map<string, string> {
    const rows = this.db
      .prepare("SELECT key, value FROM meta WHERE substr(key, 1, length(?)) = ?")
      .all(prefix, prefix) as unknown as Array<{ key: string; value: string }>
    return new Map(rows.map((row) => [row.key.slice(prefix.length), row.value]))
  }

  private readMeta(key: string) {
    const row = this.db
      .prepare("SELECT value FROM meta WHERE key = ?")
      .get(key) as { value: string } | undefined
    return row?.value
  }

  writeMeta(key: string, value: string | undefined) {
    if (value === undefined) {
      this.db.prepare("DELETE FROM meta WHERE key = ?").run(key)
      return
    }
    this.db
      .prepare(
        "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      )
      .run(key, value)
  }

  historyId() {
    return this.readMeta(HISTORY_ID_KEY)
  }

  setHistoryId(historyId: string) {
    this.writeMeta(HISTORY_ID_KEY, historyId)
  }

  authError() {
    return this.readMeta(AUTH_ERROR_KEY)
  }

  setAuthError(reason: string | undefined) {
    this.writeMeta(AUTH_ERROR_KEY, reason)
  }

  syncError() {
    return this.readMeta(SYNC_ERROR_KEY)
  }

  setSyncError(reason: string | undefined) {
    this.writeMeta(SYNC_ERROR_KEY, reason)
  }

  lastSyncAt() {
    const value = this.readMeta(LAST_SYNC_KEY)
    return value === undefined ? undefined : Number(value)
  }

  setLastSyncAt(time: number) {
    this.writeMeta(LAST_SYNC_KEY, String(time))
  }

  heartbeatAt() {
    const value = this.readMeta(HEARTBEAT_KEY)
    return value === undefined ? undefined : Number(value)
  }

  setHeartbeatAt(time: number) {
    this.writeMeta(HEARTBEAT_KEY, String(time))
  }
}

export function withStore<T>(
  dataDir: string,
  accountId: string,
  use: (store: AccountStore) => T
) {
  const store = new AccountStore(dataDir, accountId)
  try {
    return use(store)
  } finally {
    store.close()
  }
}

export function withReadOnlyStore<T>(
  dataDir: string,
  accountId: string,
  use: (store: AccountStore) => T
) {
  const store = new AccountStore(dataDir, accountId, true)
  try {
    return use(store)
  } finally {
    store.close()
  }
}

export function withExistingStore<T>(
  dataDir: string,
  accountId: string,
  use: (store: AccountStore) => T
) {
  if (!existsSync(databasePath(dataDir, accountId)))
    throw new Error(`account ${accountId} has no database: it was removed`)
  return withStore(dataDir, accountId, use)
}

export function recentMessages(
  dataDir: string,
  accountId: string,
  since: number
) {
  return withStore(dataDir, accountId, (store) => store.messagesSince(since))
}
