import { existsSync } from "node:fs"
import type { DatabaseSync } from "node:sqlite"
import type { GmailMessage } from "./api"
import {
  databasePath,
  forgetDeletedPages,
  inTransaction,
  isPrepared,
  openAccountDatabase,
  openDatabase,
  openReadOnlyDatabase,
} from "./database"
import { isLeftBehind } from "./legacy"
import { readRules, writeRule } from "./rules"
import type { UnsubscribeStatus } from "@/unsubscribe/model"

const HISTORY_ID_KEY = "history_id"
const AUTH_ERROR_KEY = "auth_error"
const SYNC_ERROR_KEY = "sync_error"
const LAST_SYNC_KEY = "last_sync_at"
const HEARTBEAT_KEY = "heartbeat_at"
const ALL_FETCHED_KEY = "all_fetched_at"
const FAILED = "1"
const FAILED_FETCH_PREFIX = "fetch_failed:"
const AFTER_EVERY_KEY = "\u{10ffff}"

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

function accountRow(db: DatabaseSync, accountId: string) {
  const row = db
    .prepare("SELECT id FROM accounts WHERE account_id = ?")
    .get(accountId) as { id: number } | undefined
  return row?.id
}

function registerAccount(db: DatabaseSync, accountId: string) {
  db.prepare(
    "INSERT INTO accounts (account_id) VALUES (?) ON CONFLICT DO NOTHING"
  ).run(accountId)
  return accountRow(db, accountId)
}

function removedError(accountId: string) {
  return new Error(`account ${accountId} is not in the database: it was removed`)
}

export class AccountStore {
  private readonly db: DatabaseSync
  private readonly accountId: string
  private readonly account: number

  constructor(
    dataDir: string,
    accountId: string,
    mode: "create" | "refuse" | "read" = "create"
  ) {
    this.db =
      mode === "read"
        ? openReadOnlyDatabase(dataDir)
        : openAccountDatabase(dataDir, accountId)
    this.accountId = accountId
    const account =
      accountRow(this.db, accountId) ??
      (mode === "create" ? registerAccount(this.db, accountId) : undefined)
    if (account === undefined) {
      this.db.close()
      throw removedError(accountId)
    }
    this.account = account
  }

  close() {
    this.db.close()
  }

  write<T>(work: () => T): T {
    if (this.db.isTransaction) return work()
    return inTransaction(this.db, () => {
      const present = this.db
        .prepare("SELECT 1 FROM accounts WHERE id = ?")
        .get(this.account)
      if (!present) throw removedError(this.accountId)
      return work()
    })
  }

  upsertMessage(message: StoredMessage) {
    this.write(() => this.putMessage(message))
  }

  private putMessage(message: StoredMessage) {
    this.db
      .prepare(
        `INSERT INTO messages (account, id, thread_id, sender, subject, labels, snippet, list_unsubscribe, list_unsubscribe_post, date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(account, id) DO UPDATE SET thread_id = excluded.thread_id, sender = excluded.sender,
           subject = excluded.subject, labels = excluded.labels, snippet = excluded.snippet,
           list_unsubscribe = excluded.list_unsubscribe,
           list_unsubscribe_post = excluded.list_unsubscribe_post, date = excluded.date`
      )
      .run(
        this.account,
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

  saveMissing(message: StoredMessage) {
    this.write(() => {
      if (!this.messageById(message.id)) this.putMessage(message)
    })
  }

  private removeMessage(id: string) {
    this.db
      .prepare("DELETE FROM messages WHERE account = ? AND id = ?")
      .run(this.account, id)
  }

  startFullFetch(
    replacedHistoryId: string | undefined,
    historyId: string,
    listedIds: string[]
  ) {
    this.write(() => {
      if (this.historyId() !== replacedHistoryId) return
      const waiting = [...this.queuedIds(), ...this.goneIds()]
      this.db.prepare("DELETE FROM fetch_queue WHERE account = ?").run(this.account)
      const add = this.db.prepare(
        "INSERT INTO fetch_queue (account, message_id) VALUES (?, ?) ON CONFLICT DO NOTHING"
      )
      listedIds.forEach((id) => add.run(this.account, id))
      this.db
        .prepare(
          `INSERT INTO fetch_queue (account, message_id)
           SELECT account, id FROM messages WHERE account = ? ORDER BY date DESC
           ON CONFLICT DO NOTHING`
        )
        .run(this.account)
      waiting.forEach((id) => add.run(this.account, id))
      this.putMeta(HISTORY_ID_KEY, historyId)
      this.putMeta(ALL_FETCHED_KEY, undefined)
    })
  }

  queueChanges(
    replacedHistoryId: string,
    historyId: string,
    changedIds: string[],
    deletedIds: string[]
  ) {
    this.write(() => {
      if (this.historyId() !== replacedHistoryId) return
      deletedIds.forEach((id) => {
        this.leaveQueue(id)
        this.removeMessage(id)
      })
      this.queueFirst(changedIds)
      this.putMeta(HISTORY_ID_KEY, historyId)
    })
  }

  private queueFirst(ids: string[]) {
    const stored = this.storedIds()
    const ordered = [
      ...ids.filter((id) => !stored.has(id)),
      ...ids.filter((id) => stored.has(id)),
    ]
    const leave = this.db.prepare(
      "DELETE FROM fetch_queue WHERE account = ? AND message_id = ? AND gone = 0"
    )
    ordered.forEach((id) => leave.run(this.account, id))
    const { first } = this.db
      .prepare("SELECT COALESCE(MIN(position), 1) AS first FROM fetch_queue")
      .get() as { first: number }
    const add = this.db.prepare(
      "INSERT INTO fetch_queue (position, account, message_id) VALUES (?, ?, ?) ON CONFLICT (account, message_id) DO NOTHING"
    )
    ordered.forEach((id, index) =>
      add.run(first - ordered.length + index, this.account, id)
    )
  }

  private storedIds() {
    const rows = this.db
      .prepare("SELECT id FROM messages WHERE account = ?")
      .all(this.account) as unknown as Array<{ id: string }>
    return new Set(rows.map(({ id }) => id))
  }

  knownIds(): Set<string> {
    return new Set([...this.storedIds(), ...this.queuedIds(), ...this.goneIds()])
  }

  isFullFetchOpen() {
    const row = this.db
      .prepare("SELECT 1 FROM fetch_queue WHERE account = ? LIMIT 1")
      .get(this.account)
    return row !== undefined
  }

  queuedIds(): string[] {
    const rows = this.db
      .prepare(
        "SELECT message_id FROM fetch_queue WHERE account = ? AND gone = 0 ORDER BY position"
      )
      .all(this.account) as unknown as Array<{ message_id: string }>
    return rows.map((row) => row.message_id)
  }

  saveQueued(message: StoredMessage) {
    this.write(() => {
      if (this.leaveQueue(message.id)) this.putMessage(message)
    })
  }

  private leaveQueue(id: string) {
    this.putMeta(`${FAILED_FETCH_PREFIX}${id}`, undefined)
    const { changes } = this.db
      .prepare("DELETE FROM fetch_queue WHERE account = ? AND message_id = ?")
      .run(this.account, id)
    return Number(changes) > 0
  }

  queueLast(id: string) {
    this.write(() => {
      this.leaveQueue(id)
      this.db
        .prepare("INSERT INTO fetch_queue (account, message_id) VALUES (?, ?)")
        .run(this.account, id)
      this.putMeta(`${FAILED_FETCH_PREFIX}${id}`, FAILED)
    })
  }

  newestFetchedId(): string | undefined {
    const row = this.db
      .prepare(
        `SELECT id FROM messages m WHERE account = ? AND NOT EXISTS
           (SELECT 1 FROM meta WHERE account = m.account AND key = ? || m.id)
         ORDER BY date DESC LIMIT 1`
      )
      .get(this.account, FAILED_FETCH_PREFIX) as { id: string } | undefined
    return row?.id
  }

  failedFetches(): Set<string> {
    return new Set(this.metaByPrefix(FAILED_FETCH_PREFIX).keys())
  }

  markGone(id: string) {
    this.write(() =>
      this.db
        .prepare(
          `INSERT INTO fetch_queue (account, message_id, gone) VALUES (?, ?, 1)
           ON CONFLICT(account, message_id) DO UPDATE SET gone = 1`
        )
        .run(this.account, id)
    )
  }

  goneIds(): string[] {
    const rows = this.db
      .prepare(
        "SELECT message_id FROM fetch_queue WHERE account = ? AND gone = 1 ORDER BY position"
      )
      .all(this.account) as unknown as Array<{ message_id: string }>
    return rows.map((row) => row.message_id)
  }

  deleteGone(id: string) {
    this.write(() => {
      const { changes } = this.db
        .prepare(
          "DELETE FROM fetch_queue WHERE account = ? AND message_id = ? AND gone = 1"
        )
        .run(this.account, id)
      this.putMeta(`${FAILED_FETCH_PREFIX}${id}`, undefined)
      if (Number(changes) > 0) this.removeMessage(id)
    })
  }

  messagesSince(since: number): StoredMessage[] {
    const rows = this.db
      .prepare("SELECT * FROM messages WHERE account = ? AND date >= ? ORDER BY date DESC")
      .all(this.account, since) as unknown as MessageRow[]
    return rows.map(fromRow)
  }

  senderRules(): Map<string, string> {
    return readRules(this.db)
  }

  unsubscribeStatuses(): Map<string, UnsubscribeStatus> {
    const rows = this.db
      .prepare("SELECT sender_id, state, at, reason FROM unsubscribes WHERE account = ?")
      .all(this.account) as unknown as Array<UnsubscribeRow>
    return new Map(
      rows.map((row) => [
        row.sender_id,
        row.reason ? { state: row.state, at: row.at, reason: row.reason } : { state: row.state, at: row.at },
      ])
    )
  }

  setUnsubscribeStatus(senderId: string, status: UnsubscribeStatus) {
    this.write(() =>
      this.db
        .prepare(
          `INSERT INTO unsubscribes (account, sender_id, state, at, reason) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(account, sender_id) DO UPDATE SET state = excluded.state, at = excluded.at, reason = excluded.reason`
        )
        .run(this.account, senderId, status.state, status.at, status.reason ?? null)
    )
  }

  newestMessageDate(): number | undefined {
    const row = this.db
      .prepare("SELECT MAX(date) AS newest FROM messages WHERE account = ?")
      .get(this.account) as {
      newest: number | null
    }
    return row.newest ?? undefined
  }

  messageById(id: string): StoredMessage | undefined {
    const row = this.db
      .prepare("SELECT * FROM messages WHERE account = ? AND id = ?")
      .get(this.account, id) as unknown as MessageRow | undefined
    return row ? fromRow(row) : undefined
  }

  logCommand(entry: CommandEntry) {
    this.write(() =>
      this.db
        .prepare(
          "INSERT INTO command_log (account, time, command, count, result, cause, ordered_by) VALUES (?, ?, ?, ?, ?, ?, ?)"
        )
        .run(
          this.account,
          entry.time,
          entry.command,
          entry.count,
          entry.result,
          entry.cause ?? null,
          entry.orderedBy ?? null
        )
    )
  }

  commandLog(): CommandEntry[] {
    const rows = this.db
      .prepare("SELECT * FROM command_log WHERE account = ? ORDER BY id")
      .all(this.account) as unknown as CommandRow[]
    return rows.map((row) => ({
      time: row.time,
      accountId: this.accountId,
      command: row.command,
      count: row.count,
      result: row.result,
      ...(row.cause === null ? {} : { cause: row.cause }),
      ...(row.ordered_by === null ? {} : { orderedBy: row.ordered_by }),
    }))
  }

  metaByPrefix(prefix: string): Map<string, string> {
    const rows = this.db
      .prepare(
        "SELECT key, value FROM meta WHERE account = ? AND key >= ? AND key < ?"
      )
      .all(this.account, prefix, `${prefix}${AFTER_EVERY_KEY}`) as unknown as Array<{ key: string; value: string }>
    return new Map(rows.map((row) => [row.key.slice(prefix.length), row.value]))
  }

  readMeta(key: string) {
    const row = this.db
      .prepare("SELECT value FROM meta WHERE account = ? AND key = ?")
      .get(this.account, key) as { value: string } | undefined
    return row?.value
  }

  writeMeta(key: string, value: string | undefined) {
    this.write(() => this.putMeta(key, value))
  }

  writeAllMeta(entries: Iterable<[key: string, value: string | undefined]>) {
    this.write(() => {
      for (const [key, value] of entries) this.putMeta(key, value)
    })
  }

  private putMeta(key: string, value: string | undefined) {
    if (value === undefined) {
      this.db
        .prepare("DELETE FROM meta WHERE account = ? AND key = ?")
        .run(this.account, key)
      return
    }
    this.db
      .prepare(
        `INSERT INTO meta (account, key, value) VALUES (?, ?, ?)
         ON CONFLICT(account, key) DO UPDATE SET value = excluded.value`
      )
      .run(this.account, key, value)
  }

  historyId() {
    return this.readMeta(HISTORY_ID_KEY)
  }

  allFetchedAt() {
    const value = this.readMeta(ALL_FETCHED_KEY)
    return value === undefined ? undefined : Number(value)
  }

  setAllFetchedAt(time: number) {
    this.writeMeta(ALL_FETCHED_KEY, String(time))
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

function useAndClose<T>(store: AccountStore, use: (store: AccountStore) => T) {
  try {
    return use(store)
  } finally {
    store.close()
  }
}

export function withStore<T>(
  dataDir: string,
  accountId: string,
  use: (store: AccountStore) => T
) {
  return useAndClose(new AccountStore(dataDir, accountId), use)
}

export function withExistingStore<T>(
  dataDir: string,
  accountId: string,
  use: (store: AccountStore) => T
) {
  return useAndClose(new AccountStore(dataDir, accountId, "refuse"), use)
}

export function withReadOnlyStore<T>(
  dataDir: string,
  accountId: string,
  use: (store: AccountStore) => T
) {
  return useAndClose(new AccountStore(dataDir, accountId, "read"), use)
}

export function hasReadableStore(dataDir: string, accountId: string) {
  if (!existsSync(databasePath(dataDir))) return false
  const db = openReadOnlyDatabase(dataDir)
  try {
    return isPrepared(db) && accountRow(db, accountId) !== undefined
  } finally {
    db.close()
  }
}

export function hasStore(dataDir: string, accountId: string) {
  const db = openAccountDatabase(dataDir, accountId)
  try {
    return accountRow(db, accountId) !== undefined
  } finally {
    db.close()
  }
}

export function movedAccounts(dataDir: string, accountIds: Array<string>) {
  const db = openDatabase(dataDir)
  try {
    return accountIds.filter((accountId) => !isLeftBehind(db, accountId))
  } finally {
    db.close()
  }
}

export function senderRules(dataDir: string) {
  const db = openDatabase(dataDir)
  try {
    return readRules(db)
  } finally {
    db.close()
  }
}

export function saveSenderRules(
  dataDir: string,
  rules: Iterable<[senderId: string, rule: string | undefined]>
) {
  const db = openDatabase(dataDir)
  try {
    inTransaction(db, () => {
      for (const [senderId, rule] of rules) writeRule(db, senderId, rule)
    })
  } finally {
    db.close()
  }
}

export function removeStore(dataDir: string, accountId: string) {
  const db = openDatabase(dataDir)
  try {
    db.prepare("DELETE FROM accounts WHERE account_id = ?").run(accountId)
    db.prepare("DELETE FROM unmoved_files WHERE account_id = ?").run(accountId)
    forgetDeletedPages(db)
  } finally {
    db.close()
  }
}

export function recentMessages(
  dataDir: string,
  accountId: string,
  since: number
) {
  return withStore(dataDir, accountId, (store) => store.messagesSince(since))
}
