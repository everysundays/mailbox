import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { readInsights, readSuggestions } from "@/ai/insights"
import { databasePath } from "@/gmail/database"
import { causeChain } from "@/gmail/errors"
import { hasStore, removeStore, withStore } from "@/gmail/store"
import { accountIdFor } from "@/gmail/tokens"
import {
  SHARED_SENDER,
  addOrderedBy,
  countRows,
  legacyBytes,
  legacyPath,
  legacyRows,
  movedRows,
  writeLegacyFile,
  writeLegacyFileOfKilledProcess,
} from "./legacy-files"
import { runScript } from "./run-script"

const FIRST_START = path.join(import.meta.dirname, "first-start.ts")
const HOME = accountIdFor("home@example.com")
const WORK = accountIdFor("work@example.com")
const SHOP = accountIdFor("shop@example.com")
const SPAWN_MS = 1500

let dataDir: string

beforeEach(() => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "mailbox-one-database-"))
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(dataDir, { recursive: true, force: true })
})

function writeThreeAccounts() {
  writeLegacyFile(dataDir, HOME, "keep")
  writeLegacyFile(dataDir, WORK, "drop")
  addOrderedBy(dataDir, WORK)
  writeLegacyFileOfKilledProcess(dataDir, SHOP)
  return { accounts: [HOME, WORK, SHOP], before: legacyBytes(dataDir) }
}

function expectAllMoved(accounts: Array<string>, before: Record<string, string>) {
  accounts.forEach((accountId) => {
    const moved = movedRows(dataDir, accountId)
    expect(moved).toEqual(legacyRows(dataDir, accountId))
    expect(moved.messages).toHaveLength(20)
  })
  expect(countRows(dataDir)).toEqual({
    accounts: 3,
    fetch_queue: 0,
    messages: 60,
    meta: 81,
    sender_rules: 6,
    unsubscribes: 6,
    command_log: 9,
  })
  expect(legacyBytes(dataDir)).toEqual(before)
}

test("the first start moves every row of every old file into one database and leaves the old files as they are", () => {
  const { accounts, before } = writeThreeAccounts()
  expect(Object.keys(before)).toContain(`${SHOP}.sqlite-wal`)
  expect(hasStore(dataDir, HOME)).toBe(true)
  expectAllMoved(accounts, before)
})

test("moved data is read back by account: summaries, suggestions, the same sender's different rules, history position", () => {
  writeThreeAccounts()
  const rules = [HOME, WORK].map((accountId) =>
    withStore(dataDir, accountId, (store) => store.senderRules().get(SHARED_SENDER))
  )
  expect(rules).toEqual(["keep", "drop"])
  withStore(dataDir, WORK, (store) => {
    expect(readInsights(store).get("mail-3")?.summary).toBe(`สรุป ${WORK} 3`)
    expect(readSuggestions(store).get("else@example.test")).toBe("look")
    expect(store.historyId()).toBe("987654321")
    expect([...store.metaByPrefix("trashed:")]).toEqual([["mail-1", "1"]])
    expect(store.heartbeatAt()).toBe(1797000000001)
    expect(store.commandLog().map((entry) => entry.accountId)).toEqual([WORK, WORK, WORK])
  })
  expect(movedRows(dataDir, WORK).command_log.map((row) => row.ordered_by)).toEqual(["worker", null, "page"])
})

test("a new account goes into the same one database file", () => {
  withStore(dataDir, HOME, (store) => store.setSenderRule(SHARED_SENDER, "keep"))
  withStore(dataDir, WORK, (store) => store.setSenderRule(SHARED_SENDER, "drop"))
  expect(readdirSync(dataDir)).toEqual([path.basename(databasePath(dataDir))])
  expect(countRows(dataDir)).toMatchObject({ accounts: 2, sender_rules: 2 })
})

test("two processes starting at the same moment move everything once", async () => {
  const { accounts, before } = writeThreeAccounts()
  const startAt = String(Date.now() + SPAWN_MS)
  const exits = await Promise.all(
    [HOME, WORK].map((accountId) => runScript(FIRST_START, [dataDir, accountId, "", startAt]))
  )
  exits.forEach((exit) => expect(exit).toEqual({ code: 0, signal: null, stderr: "" }))
  expectAllMoved(accounts, before)
}, 60_000)

test.each(["row-1", "row-30", "row-100", "before-commit", "after-commit"])(
  "a first start killed at %s leaves nothing half moved and the next start has everything once",
  async (point) => {
    const { accounts, before } = writeThreeAccounts()
    const exit = await runScript(FIRST_START, [dataDir, HOME, point])
    expect(exit.signal).toBe("SIGKILL")
    const db = new DatabaseSync(databasePath(dataDir), { readOnly: true })
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE name = 'accounts'").all()
    db.close()
    expect(tables).toHaveLength(point === "after-commit" ? 1 : 0)
    expect(hasStore(dataDir, HOME)).toBe(true)
    expectAllMoved(accounts, before)
  },
  60_000
)

test("an old file that cannot be read is named and left in place, holds back only its own account, and moves once readable", () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {})
  writeLegacyFile(dataDir, HOME)
  writeLegacyFile(dataDir, SHOP)
  writeFileSync(legacyPath(dataDir, WORK), "not a database ".repeat(100))
  const before = legacyBytes(dataDir)
  expect(hasStore(dataDir, HOME)).toBe(true)
  expect(movedRows(dataDir, SHOP)).toEqual(legacyRows(dataDir, SHOP))
  expect(errors.mock.calls.flat().join()).toContain(`${WORK}.sqlite`)
  expect(errors).toHaveBeenCalledTimes(1)
  expect(legacyBytes(dataDir)).toEqual(before)
  const refusal = `Cannot move ${WORK}.sqlite into the one database`
  expect(() => hasStore(dataDir, WORK)).toThrow(refusal)
  expect(() => withStore(dataDir, WORK, () => undefined)).toThrow(refusal)
  rmSync(legacyPath(dataDir, WORK))
  writeLegacyFile(dataDir, WORK)
  expect(hasStore(dataDir, WORK)).toBe(true)
  expect(movedRows(dataDir, WORK)).toEqual(legacyRows(dataDir, WORK))
  expect(countRows(dataDir)).toMatchObject({ accounts: 3, messages: 60 })
})

test("an old file broken in its middle leaves no half account", () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  writeLegacyFile(dataDir, HOME)
  writeLegacyFile(dataDir, WORK)
  const db = new DatabaseSync(legacyPath(dataDir, HOME))
  db.exec("ALTER TABLE sender_rules RENAME TO kept; CREATE TABLE sender_rules (sender_id TEXT, rule TEXT)")
  db.exec("INSERT INTO sender_rules VALUES ('x', NULL)")
  db.close()
  expect(hasStore(dataDir, WORK)).toBe(true)
  expect(() => hasStore(dataDir, HOME)).toThrow(/Cannot move .* into the one database/)
  expect(countRows(dataDir)).toMatchObject({ accounts: 1, messages: 20 })
})

test("mail an old process stores during the move cannot leave its history position moved without the mail", () => {
  writeLegacyFile(dataDir, HOME)
  const prepare = DatabaseSync.prototype.prepare
  let written = false
  vi.spyOn(DatabaseSync.prototype, "prepare").mockImplementation(function (this: DatabaseSync, sql: string) {
    if (sql.includes("FROM meta ORDER BY") && !written) {
      written = true
      const old = new DatabaseSync(legacyPath(dataDir, HOME))
      old.exec("INSERT INTO messages SELECT 'late', thread_id, sender, subject, labels, snippet, list_unsubscribe, date, '' FROM messages LIMIT 1")
      old.exec("UPDATE meta SET value = '987654322' WHERE key = 'history_id'")
      old.close()
    }
    return prepare.call(this, sql)
  })
  const [late, historyId] = withStore(dataDir, HOME, (store) => [store.messageById("late"), store.historyId()])
  expect(written).toBe(true)
  expect([late, historyId]).toEqual([undefined, "987654321"])
})

test("a full disk stops the start with its own error and nothing is moved", () => {
  writeLegacyFile(dataDir, HOME, "keep", 2000)
  const exec = DatabaseSync.prototype.exec
  const full = vi.spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (this: DatabaseSync, sql: string) {
    exec.call(this, sql)
    if (sql === "PRAGMA secure_delete = ON") exec.call(this, "PRAGMA max_page_count = 40; PRAGMA cache_size = 5")
  })
  const error = (() => {
    try {
      return hasStore(dataDir, HOME)
    } catch (cause) {
      return cause
    }
  })()
  expect(causeChain(error)).toBe(`Cannot move ${HOME}.sqlite into the one database <- database or disk is full`)
  full.mockRestore()
  expect(hasStore(dataDir, HOME)).toBe(true)
  expect(movedRows(dataDir, HOME)).toEqual(legacyRows(dataDir, HOME))
})

test("the move happens once: later changes stay and a removed account does not come back from its old file", () => {
  writeLegacyFile(dataDir, HOME, "keep")
  writeLegacyFile(dataDir, WORK, "keep")
  withStore(dataDir, HOME, (store) => store.setSenderRule(SHARED_SENDER, "drop"))
  removeStore(dataDir, WORK)
  expect(withStore(dataDir, HOME, (store) => store.senderRules().get(SHARED_SENDER))).toBe("drop")
  expect(hasStore(dataDir, WORK)).toBe(false)
})

test("an old file from before unsubscribes, command history and List-Unsubscribe-Post is moved too", () => {
  mkdirSync(dataDir, { recursive: true })
  writeLegacyFile(dataDir, HOME)
  const db = new DatabaseSync(legacyPath(dataDir, HOME))
  db.exec("ALTER TABLE messages DROP COLUMN list_unsubscribe_post; DROP TABLE unsubscribes; DROP TABLE command_log")
  db.close()
  const [first] = withStore(dataDir, HOME, (store) => store.messagesSince(0))
  expect(first).toMatchObject({ id: "mail-19", listUnsubscribePost: "" })
  expect(countRows(dataDir)).toMatchObject({ messages: 20, sender_rules: 2, unsubscribes: 0, command_log: 0 })
})
