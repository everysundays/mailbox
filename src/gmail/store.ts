import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import type { GmailMessage } from "./api"

const DATA_DIR_MODE = 0o700
const DATABASE_EXTENSION = ".sqlite"
const HISTORY_ID_KEY = "history_id"
const AUTH_ERROR_KEY = "auth_error"
const LAST_SYNC_KEY = "last_sync_at"

export interface StoredMessage {
  id: string
  threadId: string
  sender: string
  subject: string
  labels: string[]
  snippet: string
  listUnsubscribe: string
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
CREATE TABLE IF NOT EXISTS command_log (
  time INTEGER NOT NULL,
  account_id TEXT NOT NULL,
  command TEXT NOT NULL,
  count INTEGER NOT NULL,
  result TEXT NOT NULL,
  cause TEXT
);
`

export interface CommandEntry {
  time: number
  accountId: string
  command: string
  count: number
  result: "ok" | "failed"
  cause?: string
}

interface CommandRow {
  time: number
  account_id: string
  command: string
  count: number
  result: CommandEntry["result"]
  cause: string | null
}

interface MessageRow {
  id: string
  thread_id: string
  sender: string
  subject: string
  labels: string
  snippet: string
  list_unsubscribe: string
  date: number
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
    date: row.date,
  }
}

export function databasePath(dataDir: string, accountId: string) {
  return path.join(dataDir, `${accountId}${DATABASE_EXTENSION}`)
}

export class AccountStore {
  private readonly db: DatabaseSync

  constructor(dataDir: string, accountId: string) {
    mkdirSync(dataDir, { recursive: true, mode: DATA_DIR_MODE })
    this.db = new DatabaseSync(databasePath(dataDir, accountId))
    this.db.exec(SCHEMA)
  }

  close() {
    this.db.close()
  }

  upsertMessage(message: StoredMessage) {
    this.db
      .prepare(
        `INSERT INTO messages (id, thread_id, sender, subject, labels, snippet, list_unsubscribe, date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET thread_id = excluded.thread_id, sender = excluded.sender,
           subject = excluded.subject, labels = excluded.labels, snippet = excluded.snippet,
           list_unsubscribe = excluded.list_unsubscribe, date = excluded.date`
      )
      .run(
        message.id,
        message.threadId,
        message.sender,
        message.subject,
        JSON.stringify(message.labels),
        message.snippet,
        message.listUnsubscribe,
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
        "INSERT INTO command_log (time, account_id, command, count, result, cause) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .run(
        entry.time,
        entry.accountId,
        entry.command,
        entry.count,
        entry.result,
        entry.cause ?? null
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

  lastSyncAt() {
    const value = this.readMeta(LAST_SYNC_KEY)
    return value === undefined ? undefined : Number(value)
  }

  setLastSyncAt(time: number) {
    this.writeMeta(LAST_SYNC_KEY, String(time))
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

export function recentMessages(
  dataDir: string,
  accountId: string,
  since: number
) {
  return withStore(dataDir, accountId, (store) => store.messagesSince(since))
}
