import { readdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import type { SQLInputValue } from "node:sqlite"

const LEGACY_FILE = /^([0-9a-f]{16})\.sqlite$/
const LEGACY_TIMEOUT_MS = 10_000

const LEGACY_TABLES = {
  messages: [
    "id",
    "thread_id",
    "sender",
    "subject",
    "labels",
    "snippet",
    "list_unsubscribe",
    "list_unsubscribe_post",
    "date",
  ],
  meta: ["key", "value"],
  sender_rules: ["sender_id", "rule"],
  unsubscribes: ["sender_id", "state", "at", "reason"],
  command_log: ["time", "command", "count", "result", "cause", "ordered_by"],
}

function importTable(
  db: DatabaseSync,
  legacy: DatabaseSync,
  account: number | bigint,
  table: string,
  known: string[]
) {
  const present = new Set(
    legacy
      .prepare(`PRAGMA table_info(${table})`)
      .all()
      .map((column) => column.name)
  )
  const columns = known.filter((column) => present.has(column))
  if (columns.length === 0) return
  const insert = db.prepare(
    `INSERT INTO ${table} (account, ${columns.join(", ")})
     VALUES (?${", ?".repeat(columns.length)})`
  )
  const rows = legacy
    .prepare(`SELECT ${columns.join(", ")} FROM ${table} ORDER BY rowid`)
    .iterate() as Iterable<Record<string, SQLInputValue>>
  for (const row of rows)
    insert.run(account, ...columns.map((column) => row[column]))
}

function importLegacyFile(db: DatabaseSync, file: string, accountId: string) {
  const legacy = new DatabaseSync(file, {
    readOnly: true,
    timeout: LEGACY_TIMEOUT_MS,
  })
  try {
    legacy.exec("BEGIN")
    const { lastInsertRowid } = db
      .prepare("INSERT INTO accounts (account_id) VALUES (?)")
      .run(accountId)
    Object.entries(LEGACY_TABLES).forEach(([table, columns]) =>
      importTable(db, legacy, lastInsertRowid, table, columns)
    )
  } finally {
    legacy.close()
  }
}

export function importLegacyFiles(db: DatabaseSync, dataDir: string) {
  readdirSync(dataDir)
    .sort()
    .forEach((name) => {
      const accountId = LEGACY_FILE.exec(name)?.[1]
      if (!accountId) return
      try {
        importLegacyFile(db, path.join(dataDir, name), accountId)
      } catch (cause) {
        throw new Error(`Cannot move ${name} into the one database`, { cause })
      }
    })
}
