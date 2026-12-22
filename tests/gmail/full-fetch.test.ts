import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { readInsights, saveInsight } from "@/ai/insights"
import type { AccountDeps } from "@/gmail/accounts"
import { syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import type { AccountStore } from "@/gmail/store"
import { withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "./fake-gmail"
import { runScript } from "./run-script"

const KILLED_FETCH = path.join(import.meta.dirname, "killed-fetch.ts")
const NOW = Date.UTC(2026, 11, 2)
const NEWS_SENDER = "news@shop.example.test"
const IDS = ["a", "b", "c", "d", "e"]
const INSIGHT = { summary: "สรุปเดิม", kind: "ใบเสร็จ", action: "จ่าย", suspicious: false, version: 2 }
const EXPIRED = Object.assign(new Error("Not Found"), { status: 404 })
const accountId = accountIdFor(FAKE_ADDRESS)

let root: string
let config: GmailConfig
let gmail: FakeGmail
let deps: AccountDeps

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-full-fetch-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  saveAccountFile(config.accountsDir, { accountId, emailAddress: FAKE_ADDRESS, tokens: { access_token: "fake-access" } })
  gmail = new FakeGmail(IDS.map((id) => fakeMessage(id)))
  deps = { config, apiFor: () => gmail, now: () => NOW }
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function stored<T>(use: (store: AccountStore) => T) {
  return withStore(config.dataDir, accountId, use)
}

function storedIds() {
  return stored((store) => store.messagesSince(0).map((message) => message.id)).sort()
}

function labelsOf(id: string) {
  return stored((store) => store.messageById(id)?.labels)
}

function fetchedSince(mark: number) {
  return gmail.calls.slice(mark).filter((call) => call === "getMessage").length
}

function breakAfter(fetches: number) {
  const working = gmail.getMessage.bind(gmail)
  let left = fetches
  gmail.getMessage = async (id) => {
    if (left === 0) throw new Error("connection lost")
    left -= 1
    return working(id)
  }
  return () => (gmail.getMessage = working)
}

function expireHistory() {
  gmail.historyFailure = EXPIRED
  gmail.historyId = "200"
}

async function interruptedFullFetch(fetches = 2) {
  expireHistory()
  const repair = breakAfter(fetches)
  await expect(syncAccount(deps, accountId)).rejects.toThrow(/Sync failed/)
  gmail.historyFailure = undefined
  repair()
}

function saveOwnData() {
  stored((store) => {
    IDS.forEach((id) => saveInsight(store, id, INSIGHT))
    store.setSenderRule(NEWS_SENDER, "keep")
    store.writeMeta("trashed:a", "1")
    store.setUnsubscribeStatus(NEWS_SENDER, { state: "unsubscribed", at: 1 })
    store.logCommand({ time: 1, accountId, command: "trash", count: 2, result: "ok" })
  })
}

function ownData() {
  return stored((store) => ({
    mails: store.messagesSince(0).sort((a, b) => a.id.localeCompare(b.id)),
    insights: readInsights(store),
    rules: store.senderRules(),
    trashedOnce: store.metaByPrefix("trashed:"),
    unsubscribes: store.unsubscribeStatuses(),
    commands: store.commandLog(),
  }))
}

test("a full refetch that stops halfway keeps mail, summaries, kinds, rules and command history", async () => {
  await syncAccount(deps, accountId)
  saveOwnData()
  const before = ownData()
  await interruptedFullFetch()
  expect(ownData()).toEqual(before)
  expect(before.mails).toHaveLength(IDS.length)
  expect(before.insights.get("e")).toEqual(INSIGHT)
  await syncAccount(deps, accountId)
  expect(ownData()).toEqual(before)
})

test("the round after a stopped refetch fetches only what was left and lists nothing again", async () => {
  await syncAccount(deps, accountId)
  await interruptedFullFetch(2)
  const mark = gmail.calls.length
  const result = await syncAccount(deps, accountId)
  expect(result).toEqual({ kind: "full", fetched: 3, deleted: 0 })
  expect(fetchedSince(mark)).toBe(3)
  expect(gmail.calls.slice(mark)).not.toContain("listMessageIds")
  expect((await syncAccount(deps, accountId))?.kind).toBe("incremental")
})

test("a first fetch that stops halfway goes on in the next round", async () => {
  const repair = breakAfter(3)
  await expect(syncAccount(deps, accountId)).rejects.toThrow(/Sync failed/)
  expect(storedIds()).toEqual(["a", "b", "c"])
  repair()
  const mark = gmail.calls.length
  await syncAccount(deps, accountId)
  expect(fetchedSince(mark)).toBe(2)
  expect(storedIds()).toEqual(IDS)
})

test("a fetch killed with its process goes on from the mail it stopped at", async () => {
  const exit = await runScript(KILLED_FETCH, [config.accountsDir, config.dataDir, accountId, "4", ...IDS])
  expect(exit.signal).toBe("SIGKILL")
  expect(storedIds()).toEqual(["a", "b", "c"])
  await syncAccount(deps, accountId)
  expect(fetchedSince(0)).toBe(2)
  expect(gmail.calls).not.toContain("listMessageIds")
  expect(storedIds()).toEqual(IDS)
}, 60_000)

test("mail deleted in Gmail leaves the database after the complete refetch, never after a stopped one", async () => {
  await syncAccount(deps, accountId)
  gmail.messages.delete("a")
  gmail.messages.delete("e")
  await interruptedFullFetch(4)
  expect(storedIds()).toEqual(IDS)
  const result = await syncAccount(deps, accountId)
  expect(result?.deleted).toBe(2)
  expect(storedIds()).toEqual(["b", "c", "d"])
})

test("mail that arrives, changes or is deleted while the refetch is stopped is right after the next round", async () => {
  await syncAccount(deps, accountId)
  await interruptedFullFetch(2)
  gmail.messages.set("new", fakeMessage("new"))
  gmail.messages.set("a", fakeMessage("a", { labelIds: ["TRASH"] }))
  gmail.messages.delete("b")
  gmail.messages.delete("d")
  gmail.history = [{ historyId: "201", changedIds: ["new", "a"], deletedIds: ["b", "d"] }]
  await syncAccount(deps, accountId)
  expect(storedIds()).toEqual(["a", "c", "e", "new"])
  expect(labelsOf("a")).toEqual(["TRASH"])
  expect(stored((store) => store.historyId())).toBe("201")
})

test("mail that arrives while the refetch runs is caught by the round after it", async () => {
  await syncAccount(deps, accountId)
  expireHistory()
  const working = gmail.getMessage.bind(gmail)
  gmail.getMessage = async (id) => {
    if (id === "c") {
      gmail.historyId = "300"
      gmail.messages.set("late", fakeMessage("late"))
    }
    return working(id)
  }
  await syncAccount(deps, accountId)
  expect(stored((store) => store.historyId())).toBe("200")
  gmail.historyFailure = undefined
  gmail.history = [{ historyId: "300", changedIds: ["late"], deletedIds: [] }]
  await syncAccount(deps, accountId)
  expect(storedIds()).toEqual([...IDS, "late"])
})

test("a history position that expires while the refetch is stopped starts a new listing and still loses nothing", async () => {
  await syncAccount(deps, accountId)
  saveOwnData()
  await interruptedFullFetch(2)
  gmail.messages.set("a", fakeMessage("a", { labelIds: ["TRASH"] }))
  gmail.messages.set("new", fakeMessage("new"))
  gmail.messages.delete("b")
  gmail.historyFailure = EXPIRED
  gmail.historyId = "900"
  await syncAccount(deps, accountId)
  expect(storedIds()).toEqual(["a", "c", "d", "e", "new"])
  expect(labelsOf("a")).toEqual(["TRASH"])
  expect(stored((store) => store.historyId())).toBe("900")
  expect(ownData().insights.get("e")).toEqual(INSIGHT)
})

test("a refetch cut by the listing limit keeps older mail that Gmail still has and drops what it deleted", async () => {
  await syncAccount(deps, accountId)
  gmail.messages.delete("e")
  expireHistory()
  await syncAccount({ ...deps, config: { ...config, fullSyncLimit: 2 } }, accountId)
  expect(storedIds()).toEqual(["a", "b", "c", "d"])
})

test("two first fetches of one account at once leave every mail and one finished fetch", async () => {
  await Promise.all([syncAccount(deps, accountId), syncAccount(deps, accountId)])
  expect(storedIds()).toEqual(IDS)
  expect(stored((store) => store.isFullFetchOpen())).toBe(false)
  expect((await syncAccount(deps, accountId))?.kind).toBe("incremental")
})

test("a listing that another process has already replaced changes neither the position nor the queue", () => {
  stored((store) => {
    store.startFullFetch(undefined, "5", ["a", "b"])
    store.startFullFetch(undefined, "3", ["c"])
    expect(store.historyId()).toBe("5")
    expect(store.queuedIds()).toEqual(["a", "b"])
  })
})
