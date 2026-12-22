import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import type { RulesStep } from "@/gmail/schedule"
import { runRound } from "@/gmail/schedule"
import type { AccountStore } from "@/gmail/store"
import { saveSenderRules, toStoredMessage, withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { healthReport } from "@/health/report"
import { VirtualClock } from "../virtual-clock"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "./fake-gmail"

const START = Date.UTC(2026, 11, 2)
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const REQUEST_MS = 120
const OLD_LIMIT = 2000
const accountId = accountIdFor(FAKE_ADDRESS)

let root: string
let config: GmailConfig
let clock: VirtualClock
let gmail: FakeGmail
let fetchedAt: Array<{ id: string; at: number }>
let lines: Array<string>
let rulesRan: number

function oldMail(count: number) {
  return Array.from({ length: count }, (_, index) =>
    fakeMessage(`mail-${index}`, { internalDate: String(START - index * MINUTE) })
  )
}

function useMailbox(count: number) {
  gmail = new FakeGmail(oldMail(count))
  gmail.pageSize = 500
  const getMessage = gmail.getMessage.bind(gmail)
  gmail.getMessage = async (id) => {
    fetchedAt.push({ id, at: clock.now() })
    await clock.pause(REQUEST_MS)
    return getMessage(id)
  }
}

function stored<T>(use: (store: AccountStore) => T) {
  return withStore(config.dataDir, accountId, use)
}

function storedIds() {
  return stored((store) => store.messagesSince(0).map(({ id }) => id))
}

const countRules: RulesStep = async () => {
  rulesRan += 1
  return { trashed: 0, kept: 0, failed: 0 }
}

async function round(applyRules: RulesStep | undefined = countRules) {
  const startedAt = clock.now()
  const result = await clock.run(
    runRound({
      config,
      apiFor: () => gmail,
      now: clock.now,
      pause: clock.pause,
      log: (line) => lines.push(line),
      applyRules,
    })
  )
  const minutes = (clock.now() - startedAt) / MINUTE
  clock.moveTo(startedAt + 15 * MINUTE)
  return { result, minutes }
}

function arrive(id: string) {
  gmail.messages = new Map([[id, fakeMessage(id, { internalDate: String(clock.now()) })], ...gmail.messages])
  gmail.historyId = String(Number(gmail.historyId) + 1)
  gmail.history = [{ historyId: gmail.historyId, changedIds: [id], deletedIds: [] }]
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-older-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  saveAccountFile(
    config.accountsDir,
    { accountId, emailAddress: FAKE_ADDRESS, tokens: { access_token: "fake-access" } },
    START
  )
  clock = new VirtualClock(START)
  fetchedAt = []
  lines = []
  rulesRan = 0
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

test("every mail Gmail lists is stored, however many there are, over several rounds and each fetched once", async () => {
  useMailbox(5000)
  const left: Array<number> = []
  while (left.at(-1) !== 0) {
    const { minutes } = await round()
    expect(minutes).toBeLessThan(15)
    left.push(gmail.messages.size - storedIds().length)
    const now = clock.now() + 14 * MINUTE
    expect(healthReport(config, "commit", now).healthy).toBe(true)
  }
  expect(left).toEqual([...left].sort((a, b) => b - a))
  expect(new Set(left).size).toBe(left.length)
  expect(storedIds().sort()).toEqual([...gmail.messages.keys()].sort())
  expect(fetchedAt).toHaveLength(5000)
  expect(lines.at(-2)).toMatch(/Gmail lists 5000 mails, fetched \d+ older ones, 0 left/)
})

test("never more than 150 mails of one account are asked for in any minute, half of what Gmail allows", async () => {
  useMailbox(2000)
  await round()
  const most = Math.max(
    ...fetchedAt.map(({ at }) => fetchedAt.filter((other) => other.at >= at && other.at < at + MINUTE).length)
  )
  expect(most).toBe(150)
})

test("an account that stopped at the old limit of 2000 gets the rest, and nothing it has is fetched again", async () => {
  useMailbox(2600)
  stored((store) => {
    oldMail(OLD_LIMIT).forEach((mail) => store.upsertMessage(toStoredMessage(mail)))
    store.startFullFetch(undefined, gmail.historyId, [])
    store.queuedIds().forEach((id) => store.saveQueued(toStoredMessage(fakeMessage(id))))
  })
  await round()
  expect(storedIds()).toHaveLength(2600)
  expect(fetchedAt).toHaveLength(600)
})

test("mail that arrives while old mail is fetched is stored in its own round", async () => {
  useMailbox(4000)
  await round()
  expect(storedIds().length).toBeLessThan(4000)
  const mark = fetchedAt.length
  arrive("new")
  await round()
  expect(fetchedAt[mark].id).toBe("new")
  expect(storedIds()).toContain("new")
})

test("old mail that cannot be fetched holds back neither the rest nor the account", async () => {
  useMailbox(700)
  const getMessage = gmail.getMessage
  const broken = new Set(["mail-600", "mail-601"])
  gmail.getMessage = (id) => {
    if (broken.has(id)) return Promise.reject(Object.assign(new Error("Backend Error"), { status: 500 }))
    return getMessage(id)
  }
  const { result } = await round()
  expect(result.state === "done" && result.accounts[0].state).toBe("synced")
  expect(storedIds()).toHaveLength(698)
  expect(rulesRan).toBe(0)
  gmail.getMessage = getMessage
  await round()
  expect(storedIds()).toHaveLength(700)
  expect(rulesRan).toBe(1)
})

test("mails all over the mailbox that always fail hold back neither the rest nor new mail, and health stays right", async () => {
  useMailbox(3000)
  const broken = new Set([100, 700, 1300, 1900, 2500, 2900].map((index) => `mail-${index}`))
  const getMessage = gmail.getMessage
  gmail.getMessage = (id) => {
    if (broken.has(id)) return Promise.reject(Object.assign(new Error("Backend Error"), { status: 500 }))
    return getMessage(id)
  }
  for (let turn = 0; turn < 6; turn++) {
    arrive(`new-${turn}`)
    const { result } = await round()
    expect(result.state === "done" && result.accounts[0].state).toBe("synced")
    expect(storedIds()).toContain(`new-${turn}`)
    expect(healthReport(config, "commit", clock.now()).healthy).toBe(true)
  }
  expect(storedIds()).toHaveLength(3000 - broken.size + 6)
})

test("while Gmail answers for no mail the alert comes, also with few new mails a round, and nothing is lost", async () => {
  useMailbox(100)
  await round()
  const getMessage = gmail.getMessage
  gmail.getMessage = () => Promise.reject(Object.assign(new Error("Backend Error"), { status: 503 }))
  const healthy: Array<boolean> = []
  for (let turn = 0; turn < 6; turn++) {
    const ids = [0, 1, 2].map((index) => `new-${turn}-${index}`)
    ids.forEach(arrive)
    gmail.history = [{ historyId: gmail.historyId, changedIds: ids, deletedIds: [] }]
    await round()
    healthy.push(healthReport(config, "commit", clock.now()).healthy)
  }
  expect(healthy[0]).toBe(true)
  expect(healthy.slice(3)).toEqual([false, false, false])
  gmail.getMessage = getMessage
  gmail.history = []
  await round()
  expect(storedIds()).toHaveLength(118)
  expect(healthReport(config, "commit", clock.now()).healthy).toBe(true)
})

test("a refusal of Gmail stops old mail for this round only, and the account stays healthy", async () => {
  useMailbox(1000)
  const getMessage = gmail.getMessage
  gmail.getMessage = (id) => {
    if (id === "mail-800") return Promise.reject(Object.assign(new Error("Quota exceeded"), { status: 429 }))
    return getMessage(id)
  }
  const { result } = await round()
  expect(result.state === "done" && result.accounts[0].state).toBe("synced")
  expect(storedIds()).toHaveLength(800)
  expect(lines.some((line) => line.includes("older mail waits"))).toBe(true)
  gmail.getMessage = getMessage
  await round()
  expect(storedIds()).toHaveLength(1000)
})

test("thousands of changes are worked off over rounds, new mail first, and always-delete rules wait for them", async () => {
  useMailbox(3000)
  while (storedIds().length < 3000) await round()
  const changed = [...gmail.messages.keys()]
  changed.forEach((id) => gmail.messages.set(id, fakeMessage(id, { labelIds: ["ARCHIVED"] })))
  gmail.messages.set("new", fakeMessage("new"))
  gmail.historyId = "101"
  gmail.history = [{ historyId: "101", changedIds: [...changed, "new"], deletedIds: [] }]
  const mark = fetchedAt.length
  rulesRan = 0
  await round()
  gmail.history = []
  expect(fetchedAt[mark].id).toBe("new")
  expect(rulesRan).toBe(0)
  expect(stored((store) => store.queuedIds().length)).toBeGreaterThan(0)
  while (stored((store) => store.queuedIds().length) > 0) await round()
  expect(fetchedAt).toHaveLength(mark + 3001)
  expect(stored((store) => store.messagesSince(0).filter(({ labels }) => labels.includes("ARCHIVED")))).toHaveLength(3000)
  expect(rulesRan).toBe(1)
})

test("a finished mailbox is listed again only after a day, and what is missing then is fetched", async () => {
  useMailbox(600)
  await round()
  const listings = () => gmail.calls.filter((call) => call === "listMessageIds").length
  const mark = listings()
  gmail.messages.set("missed", fakeMessage("missed"))
  await round()
  expect(listings()).toBe(mark)
  clock.moveTo(START + DAY + 15 * MINUTE)
  await round()
  expect(listings()).toBeGreaterThan(mark)
  expect(storedIds()).toContain("missed")
})

test("new mail is fetched before mails that are asked for a second time after a 404", async () => {
  useMailbox(400)
  await round()
  stored((store) => [...gmail.messages.keys()].forEach((id) => store.markGone(id)))
  arrive("new")
  const mark = fetchedAt.length
  await round()
  expect(fetchedAt[mark].id).toBe("new")
  expect(storedIds()).toHaveLength(401)
})

test("an old mail that answers 404 is asked for once more in a later round, then no more", async () => {
  useMailbox(700)
  gmail.messages.delete("mail-650")
  const listMessageIds = gmail.listMessageIds.bind(gmail)
  gmail.listMessageIds = async (pageToken) => {
    const page = await listMessageIds(pageToken)
    return page.nextPageToken ? page : { ...page, ids: [...page.ids, "mail-650"] }
  }
  await round()
  expect(stored((store) => store.goneIds())).toEqual(["mail-650"])
  await round()
  expect(stored((store) => store.goneIds())).toEqual([])
  expect(fetchedAt.filter(({ id }) => id === "mail-650")).toHaveLength(2)
})

test("a mail stored while older mail is fetched is not written over by an older answer", () => {
  const mail = toStoredMessage(fakeMessage("a", { labelIds: ["TRASH"] }))
  stored((store) => {
    store.upsertMessage(mail)
    store.saveMissing(toStoredMessage(fakeMessage("a")))
    expect(store.messageById("a")).toEqual(mail)
  })
})

test("after an expired history all mail is compared with the list again at once", async () => {
  useMailbox(600)
  await round()
  gmail.historyFailure = Object.assign(new Error("gone"), { status: 404 })
  gmail.messages = new Map([...gmail.messages, ["late", fakeMessage("late")]])
  gmail.historyId = "300"
  await round()
  expect(storedIds()).toContain("late")
})

test("seven accounts with a long queue keep the fetching before claude within a quarter of the round", async () => {
  useMailbox(3000)
  const others = Array.from({ length: 6 }, (_, index) => `other-${index}@example.test`)
  others.forEach((address) =>
    saveAccountFile(
      config.accountsDir,
      { accountId: accountIdFor(address), emailAddress: address, tokens: { access_token: address } },
      START
    )
  )
  let readAt = 0
  await clock.run(
    runRound({
      config,
      apiFor: () => gmail,
      now: clock.now,
      pause: clock.pause,
      log: () => undefined,
      applyRules: countRules,
      readStored: async () => {
        readAt = clock.now()
      },
    })
  )
  expect((readAt - START) / MINUTE).toBeLessThan(4)
})

test("old mail nobody has sorted is not trashed by an always-delete rule", async () => {
  saveSenderRules(config.dataDir, [["news@shop.example.test", "drop"]])
  useMailbox(700)
  const { result } = await round(undefined)
  expect(storedIds()).toHaveLength(700)
  expect(gmail.calls).not.toContain("trashMessage")
  expect(result.state === "done" && result.accounts[0].state).toBe("synced")
})
