import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { databasePath, openReadOnlyDatabase } from "../gmail/database"

const WORK_FOLDER = "copy-in-progress"
const OWNER_ONLY_FOLDER = 0o700
const OWNER_ONLY_FILE = 0o600
const COUNTED = ["shared_rules", "accounts", "messages", "meta", "command_log"]

export function takeSnapshot(dataDir: string) {
  const folder = path.join(dataDir, WORK_FOLDER)
  const file = path.join(folder, "mailbox.sqlite")
  const db = openReadOnlyDatabase(dataDir)
  try {
    if (!db.prepare("SELECT 1 FROM accounts LIMIT 1").get())
      throw new Error("the database has no accounts")
    rmSync(folder, { recursive: true, force: true })
    mkdirSync(folder, { mode: OWNER_ONLY_FOLDER })
    db.prepare("VACUUM INTO ?").run(file)
    return readFileSync(file)
  } finally {
    db.close()
    rmSync(folder, { recursive: true, force: true })
  }
}

export function countRows(dataDir: string) {
  const db = openReadOnlyDatabase(dataDir)
  try {
    const check = db.prepare("PRAGMA integrity_check").get()
    if (check?.integrity_check !== "ok") throw new Error("the database is damaged")
    return Object.fromEntries(
      COUNTED.map((table) => [
        table,
        Number(db.prepare(`SELECT count(*) AS rows FROM ${table}`).get()?.rows),
      ])
    )
  } finally {
    db.close()
  }
}

export function assertNoDatabase(dataDir: string) {
  const file = databasePath(dataDir)
  if ([file, `${file}-wal`, `${file}-shm`].some((name) => existsSync(name)))
    throw new Error(`${dataDir} already has a database, nothing was changed`)
}

export function placeSnapshot(dataDir: string, bytes: Buffer) {
  assertNoDatabase(dataDir)
  mkdirSync(dataDir, { recursive: true, mode: OWNER_ONLY_FOLDER })
  writeFileSync(databasePath(dataDir), bytes, { flag: "wx", mode: OWNER_ONLY_FILE })
}
