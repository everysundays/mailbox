import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { spawnSync } from "node:child_process"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { removeAccountFiles, syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import type { KindOf, ScheduleDeps } from "@/gmail/schedule"
import { intervalMs, runRound, senderRulesStep } from "@/gmail/schedule"
import { PROTECTED_KINDS } from "@/mail/archive"
import { databasePath, withStore } from "@/gmail/store"
import { accountIdFor, listAccountIds, saveAccountFile } from "@/gmail/tokens"
import { FakeGmail, fakeMessage } from "./fake-gmail"

const SHOP_SENDER = "news@shop.example.test"
const BROKEN = "broken@example.test"
const WORKING = "working@example.test"
const MS_PER_MINUTE = 60_000
const CUSTOM_INTERVAL_MINUTES = 5
const DEFAULT_INTERVAL_MINUTES = 15
const ADVERT_KIND = "โฆษณา"
const BROKEN_TOKEN = "revoked-access"
const TOKENS = { access_token: "fake-access", refresh_token: "fake-refresh" }

let root: string
let config: GmailConfig
let lines: string[]

function connect(emailAddress: string, tokens = TOKENS) {
  const accountId = accountIdFor(emailAddress)
  saveAccountFile(config.accountsDir, { accountId, emailAddress, tokens })
  return accountId
}

function deadPid() {
  const child = spawnSync(process.execPath, ["-e", ""])
  return child.pid
}

function deps(overrides: Partial<ScheduleDeps> = {}): ScheduleDeps {
  return {
    config,
    apiFor: () => new FakeGmail([fakeMessage("a"), fakeMessage("b")]),
    log: (line) => lines.push(line),
    ...overrides,
  }
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-schedule-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  lines = []
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

test("interval defaults to 15 minutes and follows config", () => {
  expect(intervalMs(deps())).toBe(DEFAULT_INTERVAL_MINUTES * MS_PER_MINUTE)
  const custom = readGmailConfig({
    MAILBOX_SYNC_INTERVAL_MINUTES: String(CUSTOM_INTERVAL_MINUTES),
  })
  expect(intervalMs(deps({ config: custom }))).toBe(
    CUSTOM_INTERVAL_MINUTES * MS_PER_MINUTE
  )
})

test("a round never overlaps another round in the same process", async () => {
  connect(WORKING)
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  const slow = deps({
    syncOne: async () => {
      await gate
      return { kind: "full", fetched: 0, deleted: 0 }
    },
  })
  const first = runRound(slow)
  const second = await runRound(slow)
  release()
  expect(second.state).toBe("skipped")
  expect((await first).state).toBe("done")
})

function writeLock(pid: number, startedAt: number) {
  mkdirSync(config.dataDir, { recursive: true })
  writeFileSync(
    path.join(config.dataDir, "sync.lock"),
    JSON.stringify({ pid, startedAt })
  )
}

test("a live lock from another round is respected and logged", async () => {
  connect(WORKING)
  writeLock(process.pid, Date.now())
  const result = await runRound(deps())
  expect(result.state).toBe("skipped")
  expect(lines.some((line) => line.startsWith("round skipped"))).toBe(true)
  expect(existsSync(path.join(config.dataDir, "sync.lock"))).toBe(true)
})

test("a stale lock left by a dead process is taken over", async () => {
  connect(WORKING)
  writeLock(deadPid(), Date.now())
  expect((await runRound(deps())).state).toBe("done")
  expect(existsSync(path.join(config.dataDir, "sync.lock"))).toBe(false)
})

test("a lock older than the max round time is taken over", async () => {
  connect(WORKING)
  writeLock(
    process.pid,
    Date.now() - (config.maxRoundMinutes + 1) * MS_PER_MINUTE
  )
  expect((await runRound(deps())).state).toBe("done")
})

test("every finished round leaves a heartbeat for each account, a broken one included", async () => {
  const broken = connect(BROKEN, { ...TOKENS, access_token: BROKEN_TOKEN })
  const working = connect(WORKING)
  const roundAt = Date.UTC(2026, 11, 22, 3)
  const failing = new FakeGmail()
  failing.failWith = new Error("Gmail is down")
  await runRound(
    deps({
      now: () => roundAt,
      apiFor: (tokens) =>
        tokens.access_token === BROKEN_TOKEN ? failing : new FakeGmail(),
    })
  )
  const heartbeats = [broken, working].map((accountId) =>
    withStore(config.dataDir, accountId, (store) => store.heartbeatAt())
  )
  expect(heartbeats).toEqual([roundAt, roundAt])
})

test("the heartbeat of an account does not wait for the accounts after it", async () => {
  connect(WORKING)
  connect(BROKEN)
  const [first] = listAccountIds(config.accountsDir)
  const seen: Array<number | undefined> = []
  await runRound(
    deps({
      now: () => 5,
      syncOne: async () => {
        seen.push(withStore(config.dataDir, first, (store) => store.heartbeatAt()))
        return undefined
      },
    })
  )
  expect(seen).toEqual([undefined, 5])
})

test("an account removed during its round does not get a new database", async () => {
  const removed = connect(WORKING)
  await runRound(
    deps({
      syncOne: async () => {
        removeAccountFiles(config, removed)
        return undefined
      },
    })
  )
  expect(existsSync(databasePath(config.dataDir, removed))).toBe(false)
})

test("a skipped round leaves no heartbeat", async () => {
  const working = connect(WORKING)
  writeLock(process.pid, Date.now())
  await runRound(deps())
  expect(withStore(config.dataDir, working, (store) => store.heartbeatAt())).toBeUndefined()
})

test("a broken account is skipped, recorded, and the others still sync", async () => {
  const broken = connect(BROKEN, { ...TOKENS, access_token: BROKEN_TOKEN })
  const working = connect(WORKING)
  const failing = new FakeGmail()
  failing.failWith = Object.assign(new Error("invalid_grant"), { status: 401 })
  const result = await runRound(
    deps({
      apiFor: (tokens) =>
        tokens.access_token === BROKEN_TOKEN
          ? failing
          : new FakeGmail([fakeMessage("a")]),
    })
  )
  expect(result.state).toBe("done")
  if (result.state !== "done") return
  const states = Object.fromEntries(
    result.accounts.map((outcome) => [outcome.accountId, outcome.state])
  )
  expect(states).toEqual({ [broken]: "needs_login", [working]: "synced" })
  expect(
    withStore(config.dataDir, broken, (store) => store.authError())
  ).toBeTruthy()
  expect(lines.join("\n")).not.toContain("@")
})

test("drop rules trash fetched mail after the fetch, guarded mail stays", async () => {
  const accountId = connect(WORKING)
  withStore(config.dataDir, accountId, (store) =>
    store.setSenderRule(SHOP_SENDER, "drop")
  )
  const gmail = new FakeGmail([
    fakeMessage("plain"),
    fakeMessage("receipt"),
    fakeMessage("replied", { threadId: "thread-talk" }),
    fakeMessage("sent", {
      threadId: "thread-talk",
      labelIds: ["SENT"],
      headers: [{ name: "From", value: "Me <me@example.test>" }],
    }),
  ])
  const kindOf: KindOf = (message) =>
    message.id === "receipt" ? PROTECTED_KINDS[0] : ADVERT_KIND
  const rulesStep = senderRulesStep(kindOf, (line) => lines.push(line))
  const order: string[] = []
  const result = await runRound(
    deps({
      apiFor: () => gmail,
      syncOne: async (inner, id) => {
        order.push("fetch")
        return syncAccount(inner, id)
      },
      applyRules: async (inner, id) => {
        order.push("rules")
        return rulesStep(inner, id)
      },
    })
  )
  const trashed = (id: string) =>
    gmail.messages.get(id)?.labelIds.includes("TRASH")
  expect(order).toEqual(["fetch", "rules"])
  expect(trashed("plain")).toBe(true)
  expect(trashed("receipt")).toBe(false)
  expect(trashed("replied")).toBe(false)
  expect(gmail.calls.filter((call) => call === "trashMessage")).toHaveLength(1)
  expect(result.state === "done" && result.accounts[0].rules).toEqual({
    trashed: 1,
    kept: 2,
    failed: 0,
  })
  const stored = withStore(config.dataDir, accountId, (store) =>
    store.messagesSince(0).find((message) => message.id === "plain")
  )
  expect(stored?.labels).toContain("TRASH")
})

test("with no known kind, drop rules trash nothing", async () => {
  const accountId = connect(WORKING)
  withStore(config.dataDir, accountId, (store) =>
    store.setSenderRule(SHOP_SENDER, "drop")
  )
  const gmail = new FakeGmail([fakeMessage("a")])
  const result = await runRound(deps({ apiFor: () => gmail }))
  expect(gmail.calls).not.toContain("trashMessage")
  expect(result.state === "done" && result.accounts[0].rules).toEqual({
    trashed: 0,
    kept: 1,
    failed: 0,
  })
})
