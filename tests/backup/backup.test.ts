import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { sendCopy } from "@/backup/machine"
import { nightOf, nightlyCopy } from "@/backup/nightly"
import { countRows } from "@/backup/snapshot"
import { databasePath, openDatabase } from "@/gmail/database"
import { rememberReturnDay, returnDays } from "@/gmail/snoozed"
import { saveSenderRules, withStore } from "@/gmail/store"
import { makeBackupMachine } from "./backup-machine"

const DAY_MS = 24 * 60 * 60_000
const FIRST_NIGHT = new Date(2026, 0, 20, 3, 5).getTime()
const OWNER_ONLY = 0o777

let machine: ReturnType<typeof makeBackupMachine>
let now: number
let lines: Array<string>

function worker() {
  return nightlyCopy({
    machine: "jingjork",
    dataDir: machine.dataDir,
    log: (line) => lines.push(line),
    now: () => now,
  })
}

function setRules(count: number) {
  saveSenderRules(
    machine.dataDir,
    Array.from({ length: count }, (_, index) => [`sender${index}@example.test`, "drop"])
  )
}

function copies() {
  return machine.files().filter((name) => name.endsWith(".sqlite"))
}

beforeEach(() => {
  machine = makeBackupMachine()
  vi.stubEnv("PATH", machine.env.PATH)
  vi.stubEnv("FAKE_ROOT", machine.at())
  now = FIRST_NIGHT
  lines = []
  withStore(machine.dataDir, "example-account", () => undefined)
  setRules(3)
})

afterEach(() => {
  vi.unstubAllEnvs()
  machine.remove()
})

test("a night starts at three", () => {
  expect(nightOf(new Date(2026, 2, 1, 2, 59).getTime())).toBe("2026-02-28")
  expect(nightOf(new Date(2026, 2, 1, 3, 0).getTime())).toBe("2026-03-01")
})

test("one copy a night, readable by its owner only, also after the worker starts again", async () => {
  const round = worker()
  await round()
  await round()
  expect(machine.calls()).toEqual(["jingjork", "jingjork"])
  await worker()()
  expect(machine.files()).toEqual(["mailbox-2026-01-20.sqlite"])
  expect(lines).toEqual(["database copy 2026-01-20 is on jingjork, 1 kept"])
  expect(statSync(machine.folder).mode & OWNER_ONLY).toBe(0o700)
  expect(statSync(path.join(machine.folder, copies()[0])).mode & OWNER_ONLY).toBe(0o600)
  expect(readdirSync(machine.dataDir).filter((name) => !name.startsWith("mailbox.sqlite"))).toEqual([])
})

test("the fourteen newest stay, and nothing else in the folder is touched", async () => {
  mkdirSync(machine.folder, { recursive: true })
  const others = ["mailbox-2020-01-01.sqlite.old", "mailbox-old.sqlite", "notes.txt"]
  others.forEach((name) => writeFileSync(path.join(machine.folder, name), "mine"))
  const round = worker()
  for (let night = 0; night < 16; night += 1) {
    await round()
    now += DAY_MS
  }
  const kept = machine.files().filter((name) => !others.includes(name))
  expect(kept).toHaveLength(14)
  expect(kept[0]).toBe("mailbox-2026-01-22.sqlite")
  expect(kept.at(-1)).toBe("mailbox-2026-02-04.sqlite")
  expect(machine.files()).toEqual(expect.arrayContaining(others))
}, 30_000)

test("a night without an answer is caught up at a later round, and is logged once", async () => {
  machine.sleeps(true)
  const round = worker()
  await round()
  await round()
  expect(copies()).toEqual([])
  expect(lines).toHaveLength(1)
  expect(lines[0]).toContain("Operation timed out")
  machine.sleeps(false)
  now += DAY_MS / 4
  await round()
  expect(copies()).toEqual(["mailbox-2026-01-20.sqlite"])
})

test("a copy that was cut off does not count and pushes out no good one", async () => {
  const round = worker()
  for (let night = 0; night < 14; night += 1) {
    await round()
    now += DAY_MS
  }
  const good = machine.files()
  machine.cuts(true)
  await round()
  expect(machine.files()).toEqual(good)
  expect(lines.at(-1)).toContain("the copy was cut off")
  machine.cuts(false)
  await round()
  expect(copies()).toHaveLength(14)
  expect(copies().at(-1)).toBe("mailbox-2026-02-03.sqlite")
}, 30_000)

test("the newest copy restored into a test folder has the same rules, also those not yet in the main file", async () => {
  await worker()()
  now += DAY_MS
  const open = openDatabase(machine.dataDir)
  setRules(7)
  await worker()()
  open.close()
  const target = machine.at("restored")
  const { code, output } = await machine.restore(target)
  expect(output).toContain("mailbox-2026-01-21.sqlite")
  expect(code).toBe(0)
  expect(countRows(target)).toEqual(countRows(machine.dataDir))
  expect(countRows(target).shared_rules).toBe(7)
  expect(statSync(databasePath(target)).mode & OWNER_ONLY).toBe(0o600)

  const older = machine.at("older")
  await machine.restore(older, "2026-01-20")
  expect(countRows(older).shared_rules).toBe(3)
}, 30_000)

test("the days mail comes back are in the copy and in what is restored from it", async () => {
  withStore(machine.dataDir, "example-account", (store) => rememberReturnDay(store, "put-off", "2026-02-03"))
  await worker()()
  const target = machine.at("restored")
  await machine.restore(target)
  const restored = withStore(target, "example-account", returnDays)
  expect(restored).toEqual(new Map([["put-off", "2026-02-03"]]))
}, 30_000)

test("restoring never writes over a database, and says when there is no copy", async () => {
  const before = readFileSync(databasePath(machine.dataDir))
  const refused = await machine.restore(machine.dataDir)
  expect(refused.code).not.toBe(0)
  expect(refused.output).toContain("already has a database")
  expect(readFileSync(databasePath(machine.dataDir))).toEqual(before)
  expect(machine.calls()).toEqual([])
  const empty = machine.at("empty")
  expect((await machine.restore(empty)).code).not.toBe(0)
  expect(existsSync(databasePath(empty))).toBe(false)
}, 30_000)

test("two copies sent at once do not mix, whichever is cut off", async () => {
  const bytes = Buffer.alloc(3_000_000, 1)
  const whole = sendCopy("jingjork", "2026-01-20", bytes)
  machine.cuts(true)
  const cut = sendCopy("jingjork", "2026-01-20", Buffer.alloc(3_000_000, 2))
  const [first, second] = await Promise.allSettled([whole, cut])
  expect(second.status).toBe("rejected")
  if (first.status === "fulfilled")
    expect(readFileSync(path.join(machine.folder, copies()[0])).equals(bytes)).toBe(true)
  else expect(copies()).toEqual([])
  expect(machine.files().filter((name) => name.endsWith(".part"))).toEqual([])
})

test("the copy just made stays, also when the clock went back", async () => {
  now = new Date(2030, 0, 1, 4).getTime()
  for (let night = 0; night < 14; night += 1) {
    await worker()()
    now += DAY_MS
  }
  now = FIRST_NIGHT
  await worker()()
  expect(copies()).toContain("mailbox-2026-01-20.sqlite")
}, 30_000)

test("an empty database is never copied", async () => {
  machine.remove()
  machine = makeBackupMachine()
  vi.stubEnv("PATH", machine.env.PATH)
  vi.stubEnv("FAKE_ROOT", machine.at())
  mkdirSync(machine.dataDir)
  writeFileSync(databasePath(machine.dataDir), "")
  await worker()()
  openDatabase(machine.dataDir).close()
  await worker()()
  expect(copies()).toEqual([])
  expect(lines).toHaveLength(2)
  expect(lines[1]).toContain("no accounts")
})
