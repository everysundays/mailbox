import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { readAiConfig } from "@/ai/config"
import { readAiState, readInsights, readSuggestions } from "@/ai/insights"
import { removeAccountFiles } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { runRound } from "@/gmail/schedule"
import { saveSenderRules, withStore } from "@/gmail/store"
import { accountIdFor, listAccountIds, saveAccountFile, tokenFilePath } from "@/gmail/tokens"
import { FakeGmail, fakeMessage } from "../gmail/fake-gmail"
import { aiSteps, fakeAi } from "./fake-ai"

const NOW = Date.UTC(2026, 11, 2)
const MINUTE = 60_000
const SHOP_SENDER = "news@shop.example.test"
const ACCOUNTS = ["one", "two", "three"]

let root: string
let config: GmailConfig
let mailboxes: Map<string, FakeGmail>
let clock: number
let events: Array<string>
let lines: Array<string>

function connect(name: string, mails: number) {
  const accountId = accountIdFor(`${name}@example.test`)
  saveAccountFile(config.accountsDir, {
    accountId,
    emailAddress: `${name}@example.test`,
    tokens: { access_token: name },
  })
  const gmail = new FakeGmail(
    Array.from({ length: mails }, (_, index) => fakeMessage(`${name}-${index}`, { internalDate: String(NOW - index) }))
  )
  const getMessage = gmail.getMessage.bind(gmail)
  gmail.getMessage = (id) => {
    events.push("fetch")
    return getMessage(id)
  }
  mailboxes.set(name, gmail)
}

function answerFor(prompt: string) {
  if (prompt.includes("Suggest a rule")) return { rule: "" }
  if (prompt.includes("Say in Thai")) return { summary: "สรุป" }
  return { kind: "โฆษณา", action: "", suspicious: false }
}

async function round(
  minutesPerCall = 0,
  settings: Partial<GmailConfig> = {},
  onPrompt: (prompt: string) => void = () => {}
) {
  const startedAt = clock
  const callsAt: Array<number> = []
  const ai = fakeAi((prompt) => {
    events.push("ai")
    callsAt.push((clock - startedAt) / MINUTE)
    clock += minutesPerCall * MINUTE
    onPrompt(prompt)
    return answerFor(prompt)
  })
  const log = (line: string) => lines.push(line)
  const result = await runRound({
    config: { ...config, ...settings },
    apiFor: ({ access_token }) => mailboxes.get(access_token ?? "") as FakeGmail,
    now: () => clock,
    log,
    ...aiSteps(ai.runner, log, readAiConfig({})),
  })
  return { result, callsAt, prompts: ai.prompts, minutes: (clock - startedAt) / MINUTE }
}

function readPerAccount() {
  return listAccountIds(config.accountsDir).map((accountId) =>
    withStore(config.dataDir, accountId, (store) => readInsights(store).size)
  )
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-order-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  mailboxes = new Map()
  clock = NOW
  events = []
  lines = []
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

test("every account is fetched before the first claude call, and the log shows it", async () => {
  ACCOUNTS.forEach((name) => connect(name, 2))
  await round()
  expect(events.filter((event) => event === "fetch")).toHaveLength(6)
  expect(events.lastIndexOf("fetch")).toBeLessThan(events.indexOf("ai"))
  const starts = lines.findIndex((line) => line.startsWith("AI starts"))
  expect(lines.slice(0, starts).filter((line) => /^account \w+: fetched 2$/.test(line))).toHaveLength(3)
  expect(lines.slice(starts).some((line) => /^account \w+: fetched/.test(line))).toBe(false)
  expect(lines.slice(starts).filter((line) => line.includes("synced, rules"))).toHaveLength(3)
})

test("an account whose fetch fails does not hold back the reading of the others", async () => {
  ACCOUNTS.forEach((name) => connect(name, 2))
  const broken = mailboxes.get("two") as FakeGmail
  broken.failWith = new Error("Gmail is down")
  const { result } = await round()
  expect(result.state === "done" && result.accounts.map(({ state }) => state).sort()).toEqual([
    "failed",
    "synced",
    "synced",
  ])
  expect(readPerAccount().sort()).toEqual([0, 2, 2])
})

test("no claude call starts near 15 minutes, every account gets a turn, and later rounds read the rest", async () => {
  ACCOUNTS.forEach((name) => connect(name, 5))
  const first = await round(1)
  expect(Math.max(...first.callsAt)).toBeLessThan(12)
  expect(first.minutes).toBeLessThanOrEqual(15)
  expect(Math.min(...readPerAccount())).toBeGreaterThan(0)
  expect(readPerAccount()).not.toEqual([5, 5, 5])
  expect(lines.some((line) => /^AI stops near the next round: \d+ wait for it$/.test(line))).toBe(true)
  await round(1)
  await round(1)
  expect(readPerAccount()).toEqual([5, 5, 5])
  expect(lines.join("\n")).not.toContain("AI could not")
})

test("a mail cut off between its two calls stays unread, is not trashed, and both happen in the next round", async () => {
  connect("one", 1)
  saveSenderRules(config.dataDir, [[SHOP_SENDER, "drop"]])
  const gmail = mailboxes.get("one") as FakeGmail
  const { callsAt } = await round(12)
  expect(callsAt).toEqual([0])
  expect(readPerAccount()).toEqual([0])
  expect(gmail.calls).not.toContain("trashMessage")
  const [accountId] = listAccountIds(config.accountsDir)
  expect(withStore(config.dataDir, accountId, readAiState)).toBe("ok")
  await round()
  expect(readPerAccount()).toEqual([1])
  expect(gmail.calls).toContain("trashMessage")
})

test("a fetch that takes the whole round leaves all reading to the next one", async () => {
  connect("one", 2)
  const gmail = mailboxes.get("one") as FakeGmail
  const listMessageIds = gmail.listMessageIds.bind(gmail)
  gmail.listMessageIds = (pageToken) => {
    clock += 13 * MINUTE
    gmail.listMessageIds = listMessageIds
    return listMessageIds(pageToken)
  }
  expect((await round()).callsAt).toEqual([])
  expect((await round()).callsAt).not.toEqual([])
  expect(readPerAccount()).toEqual([2])
})

test("a round of 2 minutes still lets claude read in its first half", async () => {
  connect("one", 5)
  const { callsAt } = await round(0.25, { syncIntervalMinutes: 2 })
  expect(callsAt).toEqual([0, 0.25, 0.5, 0.75])
})

test("when one turn over all accounts does not fit in a round, the next round begins with those that waited", async () => {
  const names = Array.from({ length: 8 }, (_, index) => `account-${index}`)
  names.forEach((name) => connect(name, 3))
  for (let turn = 0; turn < 3; turn++) await round(1)
  expect(Math.min(...readPerAccount())).toBeGreaterThan(0)
  for (let turn = 0; turn < 3; turn++) await round(1)
  expect(readPerAccount()).toEqual(names.map(() => 3))
})

test("mail that always fails does not hold back the mail behind it", async () => {
  connect("one", 11)
  const failing = Array.from({ length: 6 }, (_, index) => `Subject one-${index}"`)
  const timeOut = (prompt: string) => {
    if (failing.some((subject) => prompt.includes(subject)) && !prompt.includes("Suggest a rule")) {
      clock += 2 * MINUTE
      throw new Error("no answer in time")
    }
  }
  await round(0, {}, timeOut)
  await round(0, {}, timeOut)
  expect(readPerAccount()[0]).toBeGreaterThanOrEqual(4)
  await round()
  expect(readPerAccount()).toEqual([11])
})

test("after claude was down for a round, the newest mail and senders go first again, before a long backlog", async () => {
  connect("one", 60)
  const gmail = mailboxes.get("one") as FakeGmail
  gmail.messages.forEach((mail, id) =>
    gmail.messages.set(id, {
      ...mail,
      headers: mail.headers.map((header) =>
        header.name === "From" ? { ...header, value: `${id}@example.test` } : header
      ),
    })
  )
  await round(0, {}, () => {
    throw new Error("claude is down")
  })
  await round()
  const [accountId] = listAccountIds(config.accountsDir)
  const read = withStore(config.dataDir, accountId, (store) => [...readInsights(store).keys()])
  const senders = withStore(config.dataDir, accountId, (store) => [...readSuggestions(store).keys()])
  const expected = Array.from({ length: 10 }, (_, index) => [`one-${index}`, `one-${index + 20}`]).flat().sort()
  expect(read.sort()).toEqual(expected)
  expect(senders.sort()).toEqual(expected.map((id) => `${id}@example.test`).sort())
})

test("nothing of an account removed during the reading goes to claude after that, the others go on", async () => {
  connect("one", 4)
  connect("two", 4)
  const removed = accountIdFor("one@example.test")
  let left = 0
  const { prompts } = await round(0, {}, (prompt) => {
    if (left > 0 || !prompt.includes("Subject one-")) return
    removeAccountFiles(config, removed)
    left = 1
  })
  const kept = accountIdFor("two@example.test")
  expect(prompts.filter((prompt) => prompt.includes("Subject one-")).length).toBeLessThanOrEqual(2)
  expect(withStore(config.dataDir, kept, readInsights).size).toBe(4)
  expect(withStore(config.dataDir, kept, readAiState)).toBe("ok")
  expect(lines.join("\n")).not.toContain("AI progress not saved")
})

test("a mail Gmail answered 404 for is neither read by claude nor trashed until it answers again", async () => {
  connect("one", 1)
  saveSenderRules(config.dataDir, [[SHOP_SENDER, "keep"]])
  const gmail = mailboxes.get("one") as FakeGmail
  await round()
  saveSenderRules(config.dataDir, [[SHOP_SENDER, "drop"]])
  const mail = fakeMessage("one-0", { internalDate: String(NOW), labelIds: ["INBOX", "STARRED"] })
  gmail.history = [{ historyId: "101", changedIds: ["one-0"], deletedIds: [] }]
  gmail.messages.delete("one-0")
  const { result } = await round()
  expect(result.state === "done" && result.accounts[0].rules).toEqual({ trashed: 0, kept: 0, failed: 0 })
  gmail.history = []
  gmail.messages.set("one-0", mail)
  await round()
  expect(gmail.messages.get("one-0")?.labelIds).toContain("TRASH")
})

test("an unread mail Gmail answered 404 for is left out of the reading", async () => {
  connect("one", 1)
  await round(0, {}, () => {
    throw new Error("claude is down")
  })
  const gmail = mailboxes.get("one") as FakeGmail
  gmail.history = [{ historyId: "101", changedIds: ["one-0"], deletedIds: [] }]
  gmail.messages.delete("one-0")
  lines = []
  expect((await round()).prompts).toEqual([])
  expect(lines.join("\n")).not.toContain("AI could not")
})

test("an account that needs a new login asks Gmail for no mail text, and one with a broken token file stops nobody", async () => {
  ACCOUNTS.forEach((name) => connect(name, 2))
  await round(0, {}, () => {
    throw new Error("claude is down")
  })
  const locked = mailboxes.get("one") as FakeGmail
  locked.failWith = Object.assign(new Error("invalid_grant"), { status: 401 })
  const mark = locked.calls.length
  const two = accountIdFor("two@example.test")
  const { applyRules, readStored } = aiSteps(fakeAi(answerFor).runner, (line) => lines.push(line))
  await runRound({
    config,
    apiFor: ({ access_token }) => mailboxes.get(access_token ?? "") as FakeGmail,
    now: () => clock,
    log: (line) => lines.push(line),
    applyRules,
    readStored: (deps, accountIds, startedAt) => {
      writeFileSync(tokenFilePath(config.accountsDir, two), "{")
      return readStored(deps, accountIds, startedAt)
    },
  })
  expect(locked.calls.slice(mark)).not.toContain("getMessageBody")
  const read = (name: string) => withStore(config.dataDir, accountIdFor(`${name}@example.test`), readInsights).size
  expect([read("one"), read("two"), read("three")]).toEqual([0, 0, 2])
})
