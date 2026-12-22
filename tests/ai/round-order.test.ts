import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { readAiConfig } from "@/ai/config"
import { readAiState, readInsights } from "@/ai/insights"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { runRound } from "@/gmail/schedule"
import { saveSenderRules, withStore } from "@/gmail/store"
import { accountIdFor, listAccountIds, saveAccountFile } from "@/gmail/tokens"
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

async function round(minutesPerCall = 0, settings: Partial<GmailConfig> = {}) {
  const startedAt = clock
  const callsAt: Array<number> = []
  const ai = fakeAi((prompt) => {
    events.push("ai")
    callsAt.push((clock - startedAt) / MINUTE)
    clock += minutesPerCall * MINUTE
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
  return { result, callsAt, minutes: (clock - startedAt) / MINUTE }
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
  expect(lines.slice(starts).some((line) => line.includes("fetched"))).toBe(false)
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
