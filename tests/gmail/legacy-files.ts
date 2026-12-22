import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import type { SQLOutputValue } from "node:sqlite"
import { databasePath } from "@/gmail/database"

const LEGACY_SCHEMA = `
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  sender TEXT NOT NULL,
  subject TEXT NOT NULL,
  labels TEXT NOT NULL,
  snippet TEXT NOT NULL,
  list_unsubscribe TEXT NOT NULL,
  date INTEGER NOT NULL
);
CREATE INDEX messages_date ON messages (date);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sender_rules (sender_id TEXT PRIMARY KEY, rule TEXT NOT NULL);
CREATE TABLE unsubscribes (sender_id TEXT PRIMARY KEY, state TEXT NOT NULL, at INTEGER NOT NULL, reason TEXT);
CREATE TABLE command_log (
  time INTEGER NOT NULL,
  account_id TEXT NOT NULL,
  command TEXT NOT NULL,
  count INTEGER NOT NULL,
  result TEXT NOT NULL,
  cause TEXT
);
ALTER TABLE messages ADD COLUMN list_unsubscribe_post TEXT NOT NULL DEFAULT '';
`

const COMPARED = {
  messages:
    "id, thread_id, sender, subject, labels, snippet, list_unsubscribe, list_unsubscribe_post, date",
  meta: "key, value",
  sender_rules: "sender_id, rule",
  unsubscribes: "sender_id, state, at, reason",
  command_log: "time, account_id, command, count, result, cause, ordered_by",
}

export const SHARED_SENDER = "news@shop.example.test"

export type Rows = Record<string, Array<Record<string, SQLOutputValue>>>

export function legacyPath(dataDir: string, accountId: string) {
  return path.join(dataDir, `${accountId}.sqlite`)
}

function fill(db: DatabaseSync, accountId: string, rule: string, mails: number) {
  const message = db.prepare("INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
  const meta = db.prepare("INSERT INTO meta VALUES (?, ?)")
  db.exec("BEGIN")
  for (let index = 0; index < mails; index += 1) {
    const id = `mail-${index}`
    const labels = JSON.stringify(index % 2 ? ["INBOX", "UNREAD"] : ["TRASH"])
    message.run(id, `thread-${id}`, `ร้าน <${SHARED_SENDER}>`, `เรื่อง ${accountId} ${index}`, labels, "it's \"ok\" 📬", "<https://example.test/u>", 1_797_000_000_000 + index, "One-Click")
    meta.run(`ai_insight:${id}`, JSON.stringify({ summary: `สรุป ${accountId} ${index}`, kind: "คน", action: "", suspicious: false, version: 2 }))
  }
  meta.run("ai_rule:someone@example.test", "")
  meta.run("ai_rule:else@example.test", "look")
  meta.run("trashed:mail-1", "1")
  meta.run("history_id", "987654321")
  meta.run("last_sync_at", "1797000000000")
  meta.run("heartbeat_at", "1797000000001")
  meta.run("sync_error", "Gmail is down")
  db.prepare("INSERT INTO sender_rules VALUES (?, ?)").run(SHARED_SENDER, rule)
  db.prepare("INSERT INTO sender_rules VALUES (?, ?)").run(`only-${accountId}@example.test`, "look")
  db.prepare("INSERT INTO unsubscribes VALUES (?, ?, ?, ?)").run(SHARED_SENDER, "failed", 5, "guarded")
  db.prepare("INSERT INTO unsubscribes VALUES (?, ?, ?, ?)").run("done@example.test", "unsubscribed", 6, null)
  const command = db.prepare(
    "INSERT INTO command_log (time, account_id, command, count, result, cause) VALUES (?, ?, ?, ?, ?, ?)"
  )
  command.run(9, accountId, "trash", 3, "ok", null)
  command.run(9, accountId, "trash", 3, "ok", null)
  command.run(7, accountId, "reply", 0, "failed", "quota")
  db.exec("COMMIT")
}

export function writeLegacyFile(dataDir: string, accountId: string, rule = "keep", mails = 20) {
  mkdirSync(dataDir, { recursive: true })
  const db = new DatabaseSync(legacyPath(dataDir, accountId))
  db.exec("PRAGMA journal_mode = wal")
  db.exec(LEGACY_SCHEMA)
  fill(db, accountId, rule, mails)
  db.close()
}

export function addOrderedBy(dataDir: string, accountId: string) {
  const db = new DatabaseSync(legacyPath(dataDir, accountId))
  db.exec("ALTER TABLE command_log ADD COLUMN ordered_by TEXT")
  db.exec("UPDATE command_log SET ordered_by = 'page' WHERE command = 'reply'")
  db.exec("UPDATE command_log SET ordered_by = 'worker' WHERE rowid = 1")
  db.close()
}

export function writeLegacyFileOfKilledProcess(dataDir: string, accountId: string) {
  const live = path.join(dataDir, "live")
  mkdirSync(live, { recursive: true })
  const db = new DatabaseSync(legacyPath(live, accountId))
  db.exec("PRAGMA journal_mode = wal")
  db.exec(LEGACY_SCHEMA)
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)")
  fill(db, accountId, "drop", 20)
  const suffixes = ["", "-wal"]
  suffixes.forEach((suffix) =>
    copyFileSync(`${legacyPath(live, accountId)}${suffix}`, `${legacyPath(dataDir, accountId)}${suffix}`)
  )
  db.close()
  rmSync(live, { recursive: true })
}

export function legacyBytes(dataDir: string) {
  return Object.fromEntries(
    readdirSync(dataDir)
      .filter((name) => /^[0-9a-f]{16}\.sqlite(-wal)?$/.test(name))
      .map((name) => [name, readFileSync(path.join(dataDir, name)).toString("base64")])
      .filter(([, bytes]) => bytes !== "")
  )
}

function rowsOf(db: DatabaseSync, select: (table: string, columns: string) => string): Rows {
  return Object.fromEntries(
    Object.entries(COMPARED).map(([table, columns]) => [table, db.prepare(select(table, columns)).all()])
  )
}

export function legacyRows(dataDir: string, accountId: string) {
  const db = new DatabaseSync(legacyPath(dataDir, accountId), { readOnly: true })
  try {
    const hasOrigin = db
      .prepare("PRAGMA table_info(command_log)")
      .all()
      .some((column) => column.name === "ordered_by")
    return rowsOf(db, (table, columns) => {
      const selected = hasOrigin ? columns : columns.replace("ordered_by", "NULL AS ordered_by")
      return `SELECT ${selected} FROM ${table} ORDER BY rowid`
    })
  } finally {
    db.close()
  }
}

export function movedRows(dataDir: string, accountId: string) {
  const db = new DatabaseSync(databasePath(dataDir), { readOnly: true })
  try {
    return rowsOf(db, (table, columns) => {
      const selected = columns.replace("account_id", `'${accountId}' AS account_id`)
      return `SELECT ${selected} FROM ${table}
        WHERE account = (SELECT id FROM accounts WHERE account_id = '${accountId}') ORDER BY rowid`
    })
  } finally {
    db.close()
  }
}

export function countRows(dataDir: string) {
  const db = new DatabaseSync(databasePath(dataDir), { readOnly: true })
  try {
    return Object.fromEntries(
      ["accounts", "fetch_queue", ...Object.keys(COMPARED)].map((table) => [
        table,
        db.prepare(`SELECT COUNT(*) AS rows FROM ${table}`).get()?.rows,
      ])
    )
  } finally {
    db.close()
  }
}
