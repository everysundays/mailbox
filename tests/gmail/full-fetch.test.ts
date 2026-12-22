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
import { toStoredMessage, saveSenderRules, withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "./fake-gmail"
import { runScript } from "./run-script"

const KILLED_FETCH = path.join(import.meta.dirname, "killed-fetch.ts")
const NOW = Date.UTC(2026, 11, 2)
const NEWS_SENDER = "news@shop.example.test"
const IDS = ["a", "b", "c", "d", "e"]
const INSIGHT = { summary: "สรุปเดิม", kind: "ใบเสร็จ", action: "จ่าย", suspicious: false, version: 2 }
const QUOTA = Object.assign(new Error("Quota exceeded"), { status: 429 })
const BROKEN = Object.assign(new Error("Backend Error"), { status: 500 })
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
    if (left === 0) throw QUOTA
    left -= 1
    return working(id)
  }
  return () => (gmail.getMessage = working)
}

function failFor(...broken: Array<string>) {
  const working = gmail.getMessage.bind(gmail)
  gmail.getMessage = async (id) => {
    const message = working(id)
    if (broken.includes(id)) throw BROKEN
    return message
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
    store.writeMeta("trashed:a", "1")
    store.setUnsubscribeStatus(NEWS_SENDER, { state: "unsubscribed", at: 1 })
    store.logCommand({ time: 1, accountId, command: "trash", count: 2, result: "ok" })
  })
  saveSenderRules(config.dataDir, [[NEWS_SENDER, "keep"]])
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

test("mail deleted in Gmail leaves the database when two rounds got 404, never after a stopped refetch", async () => {
  await syncAccount(deps, accountId)
  gmail.messages.delete("a")
  gmail.messages.delete("e")
  await interruptedFullFetch(4)
  expect(storedIds()).toEqual(IDS)
  expect((await syncAccount(deps, accountId))?.deleted).toBe(1)
  expect(storedIds()).toHaveLength(4)
  expect((await syncAccount(deps, accountId))?.deleted).toBe(1)
  expect(storedIds()).toEqual(["b", "c", "d"])
  expect(stored((store) => store.isFullFetchOpen())).toBe(false)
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
  gmail.historyFailure = undefined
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
  expect(storedIds()).toEqual(IDS)
  gmail.historyFailure = undefined
  await syncAccount(deps, accountId)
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

test("a mail that cannot be fetched is passed over, keeps the refetch open, is tried again and does not keep a deleted one", async () => {
  await syncAccount(deps, accountId)
  gmail.messages.delete("e")
  expireHistory()
  const repair = failFor("b")
  expect(await syncAccount(deps, accountId)).toEqual({ kind: "full", fetched: 3, deleted: 0, passedOver: 1 })
  expect(storedIds()).toEqual(IDS)
  gmail.historyFailure = undefined
  expect(await syncAccount(deps, accountId)).toEqual({ kind: "full", fetched: 0, deleted: 1, passedOver: 1 })
  expect(stored((store) => store.isFullFetchOpen())).toBe(true)
  repair()
  expect(await syncAccount(deps, accountId)).toEqual({ kind: "full", fetched: 1, deleted: 0 })
  expect(storedIds()).toEqual(["a", "b", "c", "d"])
})

test("a new mail that cannot be fetched does not hold back the mail after it and is not lost", async () => {
  await syncAccount(deps, accountId)
  ;["bad", "good"].forEach((id) => gmail.messages.set(id, fakeMessage(id)))
  gmail.history = [{ historyId: "101", changedIds: ["bad", "good"], deletedIds: [] }]
  const repair = failFor("bad")
  expect((await syncAccount(deps, accountId))?.passedOver).toBe(1)
  expect(storedIds()).toEqual([...IDS, "good"])
  expect(stored((store) => store.historyId())).toBe("101")
  gmail.history = []
  repair()
  await syncAccount(deps, accountId)
  expect(storedIds()).toEqual(["a", "b", "bad", "c", "d", "e", "good"])
})

test("a waiting mail that a new listing no longer holds is still fetched", async () => {
  await syncAccount(deps, accountId)
  gmail.messages.set("bad", fakeMessage("bad"))
  gmail.history = [{ historyId: "101", changedIds: ["bad"], deletedIds: [] }]
  const repair = failFor("bad")
  await syncAccount(deps, accountId)
  repair()
  expireHistory()
  await syncAccount({ ...deps, config: { ...config, fullSyncLimit: 2 } }, accountId)
  expect(storedIds()).toEqual(["a", "b", "bad", "c", "d", "e"])
})

test("many broken mails at the front of the queue do not hold back the rest for good", async () => {
  const broken = Array.from({ length: 7 }, (_, index) => `broken-${index}`)
  gmail.messages = new Map([...broken, ...IDS].map((id) => [id, fakeMessage(id)]))
  failFor(...broken)
  await expect(syncAccount(deps, accountId)).rejects.toThrow(/Sync failed/)
  expect(fetchedSince(0)).toBe(5)
  await expect(syncAccount(deps, accountId)).rejects.toThrow(/Sync failed/)
  expect(storedIds()).toEqual(IDS)
})

test.each([429, 403, 401])("an answer of %s stops the round at once and passes over nothing", async (status) => {
  const working = gmail.getMessage.bind(gmail)
  gmail.getMessage = async (id) => {
    const message = working(id)
    if (id === "b") throw Object.assign(new Error("refused"), { status })
    return message
  }
  await syncAccount(deps, accountId).catch(() => undefined)
  expect(fetchedSince(0)).toBe(2)
  expect(stored((store) => store.queuedIds())).toEqual(["b", "c", "d", "e"])
})

test("a mail that answers 404 once and comes back through history is kept", async () => {
  await syncAccount(deps, accountId)
  expireHistory()
  const working = gmail.getMessage.bind(gmail)
  gmail.getMessage = async (id) => {
    if (id === "a") throw EXPIRED
    if (id === "c") throw QUOTA
    return working(id)
  }
  await expect(syncAccount(deps, accountId)).rejects.toThrow(/Sync failed/)
  expect(stored((store) => store.queuedIds())).toEqual(["c", "d", "e"])
  gmail.getMessage = working
  gmail.historyFailure = undefined
  gmail.history = [{ historyId: "201", changedIds: ["a"], deletedIds: [] }]
  await syncAccount(deps, accountId)
  expect(storedIds()).toEqual(IDS)
  expect(stored((store) => store.isFullFetchOpen())).toBe(false)
})

test("a mail that answers 404 once in a refetch is asked for again in the next round", async () => {
  await syncAccount(deps, accountId)
  expireHistory()
  const working = gmail.getMessage.bind(gmail)
  const refused = new Set(["b"])
  gmail.getMessage = async (id) => {
    if (refused.delete(id)) throw EXPIRED
    return working(id)
  }
  await syncAccount(deps, accountId)
  expect(stored((store) => store.goneIds())).toEqual(["b"])
  gmail.historyFailure = undefined
  await syncAccount(deps, accountId)
  expect(storedIds()).toEqual(IDS)
  expect(stored((store) => store.isFullFetchOpen())).toBe(false)
})

test("a mail that answered 404 while another failed is asked for again in the round that ends the refetch", async () => {
  await syncAccount(deps, accountId)
  expireHistory()
  const working = gmail.getMessage.bind(gmail)
  gmail.getMessage = async (id) => {
    if (id === "c") throw EXPIRED
    if (id === "e") throw BROKEN
    return working(id)
  }
  await syncAccount(deps, accountId)
  gmail.getMessage = working
  gmail.historyFailure = undefined
  await syncAccount(deps, accountId)
  expect(storedIds()).toEqual(IDS)
  expect(stored((store) => store.isFullFetchOpen())).toBe(false)
})

test("a slower process does not put back an old copy of a queued mail that history changed or deleted", () => {
  const copy = (id: string, labelIds: Array<string>) => toStoredMessage(fakeMessage(id, { labelIds }))
  stored((store) => {
    store.startFullFetch(undefined, "5", ["changed", "deleted"])
    store.saveFetched(copy("changed", ["TRASH"]))
    store.deleteMessage("deleted")
    store.saveQueued(copy("changed", ["INBOX"]))
    store.saveQueued(copy("deleted", ["INBOX"]))
  })
  expect(storedIds()).toEqual(["changed"])
  expect(labelsOf("changed")).toEqual(["TRASH"])
})

test("a 404 of a slower process does not delete a mail that waits again or came back", () => {
  stored((store) => {
    const mails = ["waiting", "back", "gone"].map((id) => toStoredMessage(fakeMessage(id)))
    mails.forEach((mail) => {
      store.upsertMessage(mail)
      store.markGone(mail.id)
    })
    store.queueLast("waiting")
    store.saveFetched(mails[1])
    mails.forEach(({ id }) => store.deleteGone(id))
    expect(store.queuedIds()).toEqual(["waiting"])
  })
  expect(storedIds()).toEqual(["back", "waiting"])
})
