import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { AccountDeps } from "@/gmail/accounts"
import { syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { AccountStore, withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "./fake-gmail"
import { runScript } from "./run-script"

const KILLED_FETCH = path.join(import.meta.dirname, "killed-fetch.ts")
const NOW = Date.UTC(2026, 11, 2)
const RUNS = 400
const ROUNDS = 8
const FIRST_HISTORY_ID = 100
const accountId = accountIdFor(FAKE_ADDRESS)

let root: string
let config: GmailConfig

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-missing-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  saveAccountFile(config.accountsDir, { accountId, emailAddress: FAKE_ADDRESS, tokens: { access_token: "fake-access" } })
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

function answer(status: number) {
  return Object.assign(new Error(`answer ${status}`), { status })
}

class LiveGmail extends FakeGmail {
  private changes: Array<{ id: string; deleted: boolean }> = []
  private oldestKept = FIRST_HISTORY_ID
  onCall: (call: string, id: string) => void = () => {}

  private record(id: string, deleted: boolean) {
    this.changes.push({ id, deleted })
    this.historyId = String(FIRST_HISTORY_ID + this.changes.length)
  }

  receive(id: string) {
    this.messages.set(id, fakeMessage(id))
    this.record(id, false)
  }

  label(id: string, label: string) {
    this.messages.set(id, fakeMessage(id, { labelIds: ["INBOX", label] }))
    this.record(id, false)
  }

  deleteForGood(id: string) {
    this.messages.delete(id)
    this.record(id, true)
  }

  expireHistory() {
    this.oldestKept = Number(this.historyId)
  }

  override async getProfile() {
    this.onCall("getProfile", "")
    return super.getProfile()
  }

  override async listMessageIds(pageToken?: string) {
    this.onCall("listMessageIds", "")
    return super.listMessageIds(pageToken)
  }

  override async getMessage(id: string) {
    this.onCall("getMessage", id)
    return super.getMessage(id)
  }

  override async listHistory(start: string) {
    this.calls.push("listHistory")
    this.onCall("listHistory", "")
    if (Number(start) < this.oldestKept) throw answer(404)
    const since = this.changes.slice(Number(start) - FIRST_HISTORY_ID)
    return {
      historyId: this.historyId,
      nextPageToken: undefined,
      changedIds: since.filter(({ deleted }) => !deleted).map(({ id }) => id),
      deletedIds: since.filter(({ deleted }) => deleted).map(({ id }) => id),
    }
  }
}

function depsFor(gmail: FakeGmail): AccountDeps {
  return { config, apiFor: () => gmail, now: () => NOW }
}

function stored<T>(use: (store: AccountStore) => T) {
  return withStore(config.dataDir, accountId, use)
}

function storedLabels() {
  return Object.fromEntries(
    stored((store) => store.messagesSince(0).map(({ id, labels }) => [id, labels] as const)).sort(([a], [b]) =>
      a.localeCompare(b)
    )
  )
}

function gmailLabels(gmail: FakeGmail) {
  return Object.fromEntries(
    [...gmail.messages.values()].map(({ id, labelIds }) => [id, labelIds] as const).sort(([a], [b]) => a.localeCompare(b))
  )
}

async function startedMailbox() {
  const gmail = new LiveGmail()
  ;["a", "b", "c"].forEach((id) => gmail.receive(id))
  await syncAccount(depsFor(gmail), accountId)
  return gmail
}

test("a mail that answers 404 through one normal round stays, and is up to date after the next", async () => {
  const gmail = await startedMailbox()
  gmail.label("a", "STARRED")
  gmail.onCall = (_, id) => {
    if (id === "a") throw answer(404)
  }
  expect((await syncAccount(depsFor(gmail), accountId))?.deleted).toBe(0)
  expect(storedLabels().a).toEqual(["INBOX"])
  gmail.onCall = () => {}
  await syncAccount(depsFor(gmail), accountId)
  expect(storedLabels()).toEqual(gmailLabels(gmail))
  expect(stored((store) => store.isFullFetchOpen())).toBe(false)
})

test("a new mail that answers 404 once is in the app after the next round", async () => {
  const gmail = await startedMailbox()
  gmail.receive("new")
  gmail.onCall = (_, id) => {
    if (id === "new") throw answer(404)
  }
  await syncAccount(depsFor(gmail), accountId)
  gmail.onCall = () => {}
  await syncAccount(depsFor(gmail), accountId)
  expect(Object.keys(storedLabels())).toEqual(["a", "b", "c", "new"])
})

test("a new mail that answers 404 once is kept when the history expires before the next round", async () => {
  const gmail = await startedMailbox()
  gmail.receive("new")
  gmail.onCall = (_, id) => {
    if (id === "new") throw answer(404)
  }
  await syncAccount(depsFor(gmail), accountId)
  gmail.onCall = () => {}
  gmail.receive("newer")
  gmail.expireHistory()
  await syncAccount({ ...depsFor(gmail), config: { ...config, fullSyncLimit: 1 } }, accountId)
  expect(Object.keys(storedLabels())).toContain("new")
})

test("a mail that history reports as deleted leaves in the same round", async () => {
  const gmail = await startedMailbox()
  gmail.deleteForGood("a")
  const mark = gmail.calls.length
  expect((await syncAccount(depsFor(gmail), accountId))?.deleted).toBe(1)
  expect(Object.keys(storedLabels())).toEqual(["b", "c"])
  expect(gmail.calls.slice(mark)).not.toContain("getMessage")
})

test("a mail that answered 404 and is then reported as deleted is not asked for again", async () => {
  const gmail = await startedMailbox()
  gmail.label("a", "STARRED")
  gmail.messages.delete("a")
  await syncAccount(depsFor(gmail), accountId)
  gmail.deleteForGood("a")
  gmail.onCall = (call) => {
    if (call === "getMessage") throw answer(500)
  }
  expect(await syncAccount(depsFor(gmail), accountId)).toEqual({ kind: "full", fetched: 0, deleted: 1 })
  expect(stored((store) => store.isFullFetchOpen())).toBe(false)
})

test("a mail that answers 404 in two rounds leaves, although history never reports it", async () => {
  const gmail = await startedMailbox()
  gmail.label("a", "STARRED")
  gmail.messages.delete("a")
  await syncAccount(depsFor(gmail), accountId)
  expect(Object.keys(storedLabels())).toEqual(["a", "b", "c"])
  expect((await syncAccount(depsFor(gmail), accountId))?.deleted).toBe(1)
  expect(Object.keys(storedLabels())).toEqual(["b", "c"])
  expect((await syncAccount(depsFor(gmail), accountId))?.kind).toBe("incremental")
})

test.each([
  ["came back", ["a", "b"], ["a", "b"]],
  ["is deleted", ["b"], ["b"]],
])("a process killed after the first 404 of a mail that %s ends right in later rounds", async (_, live, expected) => {
  const seeded = new LiveGmail()
  ;["a", "b"].forEach((id) => seeded.receive(id))
  await syncAccount(depsFor(seeded), accountId)
  const exit = await runScript(KILLED_FETCH, [config.accountsDir, config.dataDir, accountId, "2", "b"])
  expect(exit.signal).toBe("SIGKILL")
  expect(stored((store) => store.goneIds())).toEqual(["a"])
  expect(Object.keys(storedLabels())).toEqual(["a", "b"])
  const gmail = new FakeGmail(live.map((id) => fakeMessage(id)))
  await syncAccount(depsFor(gmail), accountId)
  await syncAccount(depsFor(gmail), accountId)
  expect(Object.keys(storedLabels())).toEqual(expected)
}, 60_000)

function randomFrom(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32
  }
}

const WRITES = [
  "deleteMessage",
  "deleteGone",
  "markGone",
  "queueLast",
  "saveFetched",
  "saveQueued",
  "setHistoryId",
  "startFullFetch",
] as const

function dieAtRandomWrite(chance: () => boolean) {
  WRITES.forEach((name) => {
    const write = AccountStore.prototype[name] as (...args: Array<unknown>) => unknown
    vi.spyOn(AccountStore.prototype, name).mockImplementation(function (this: AccountStore, ...args: Array<unknown>) {
      if (chance()) throw new Error("killed before the write")
      const result = write.apply(this, args)
      if (chance()) throw new Error("killed after the write")
      return result as never
    })
  })
}

async function randomRun(seed: number, seen: Record<string, number>) {
  const random = randomFrom(seed)
  const chance = (share: number) => random() < share
  const gmail = new LiveGmail()
  let made = 0
  const change = () => {
    const ids = [...gmail.messages.keys()]
    const id = ids[Math.floor(random() * ids.length)]
    if (!id || chance(0.4)) return gmail.receive(`mail-${(made += 1)}`)
    if (chance(0.5)) return gmail.label(id, `label-${(made += 1)}`)
    gmail.deleteForGood(id)
  }
  let missedOnce: Array<string> = []
  const falseNow = new Set<string>()
  let trouble = true
  gmail.onCall = (call, id) => {
    if (!trouble) return
    if (call !== "listMessageIds" && chance(0.1)) change()
    if (chance(0.04)) throw answer(429)
    if (chance(0.12)) throw answer(500)
    if (call !== "getMessage" || !gmail.messages.has(id)) return
    if (falseNow.has(id) || (!missedOnce.includes(id) && chance(0.2))) {
      falseNow.add(id)
      seen.falseAnswers += 1
      throw answer(404)
    }
  }
  dieAtRandomWrite(() => trouble && chance(0.02))
  for (let turn = 0; turn < 4; turn++) change()
  for (let turn = 0; turn < ROUNDS; turn++) {
    const before = Object.keys(storedLabels())
    const result = await syncAccount(depsFor(gmail), accountId).catch(() => undefined)
    seen[result ? "finished" : "stopped"] += 1
    const after = storedLabels()
    const lost = before.filter((id) => gmail.messages.has(id) && !(id in after))
    expect(lost, `seed ${seed}, round ${turn}`).toEqual([])
    missedOnce = stored((store) => store.goneIds())
    falseNow.clear()
    if (chance(0.5)) change()
    if (chance(0.2)) {
      gmail.expireHistory()
      seen.expiries += 1
    }
  }
  trouble = false
  for (let turn = 0; turn < 3; turn++) await syncAccount(depsFor(gmail), accountId)
  expect(storedLabels(), `seed ${seed}`).toEqual(gmailLabels(gmail))
  expect(stored((store) => store.isFullFetchOpen()), `seed ${seed}`).toBe(false)
  vi.restoreAllMocks()
  rmSync(config.dataDir, { recursive: true, force: true })
}

test(`${RUNS} random runs of 404, 429, 500, expired history and killed rounds lose no mail and keep no deleted one`, async () => {
  const seen = { falseAnswers: 0, finished: 0, stopped: 0, expiries: 0 }
  for (let seed = 1; seed <= RUNS; seed++) await randomRun(seed, seen)
  Object.values(seen).forEach((count) => expect(count).toBeGreaterThan(RUNS / 2))
}, 90_000)
