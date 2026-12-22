import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, expect, test } from "vitest"
import { readInsights, readSuggestions } from "@/ai/insights"
import { databasePath } from "@/gmail/database"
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

afterEach(() => rmSync(dataDir, { recursive: true, force: true }))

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
    expect(store.commandLog().map((entry) => entry.orderedBy)).toEqual(["worker", undefined, "page"])
  })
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

test("an old file that cannot be read stops the move, names the file, and moves nothing until it can be read", () => {
  writeLegacyFile(dataDir, HOME)
  writeFileSync(legacyPath(dataDir, WORK), "not a database ".repeat(100))
  expect(() => hasStore(dataDir, HOME)).toThrow(`Cannot move ${WORK}.sqlite into the one database`)
  rmSync(legacyPath(dataDir, WORK))
  writeLegacyFile(dataDir, WORK)
  expect(hasStore(dataDir, WORK)).toBe(true)
  expect(movedRows(dataDir, HOME)).toEqual(legacyRows(dataDir, HOME))
  expect(countRows(dataDir)).toMatchObject({ accounts: 2, messages: 40 })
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
