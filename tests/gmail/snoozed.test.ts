import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { saveInsight } from "@/ai/insights"
import { createAiGmailSource } from "@/ai/gmail"
import type { AccountDeps } from "@/gmail/accounts"
import { syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { returnDays } from "@/gmail/snoozed"
import { withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { createGmailSource } from "@/mail/gmail-source"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "./fake-gmail"

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = Date.parse("2026-12-20T10:00:00+07:00")
const EXPIRED = Object.assign(new Error("Not Found"), { status: 404 })
const THREAD = "thread-quote"
const accountId = accountIdFor(FAKE_ADDRESS)

let root: string
let config: GmailConfig
let gmail: FakeGmail
let deps: AccountDeps
let now: number

function put(id: string, at: number, { threadId = THREAD, labelIds = ["INBOX"] } = {}) {
  gmail.messages.set(
    id,
    fakeMessage(id, {
      threadId,
      labelIds,
      internalDate: String(at),
      headers: [
        { name: "From", value: "Friend <friend@example.test>" },
        { name: "Subject", value: id },
      ],
    })
  )
}

beforeEach(async () => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-snoozed-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  saveAccountFile(config.accountsDir, { accountId, emailAddress: FAKE_ADDRESS, tokens: { access_token: "fake" } })
  gmail = new FakeGmail()
  now = NOW
  deps = { config, apiFor: () => gmail, now: () => now }
  put("quote", NOW - 6 * DAY)
  put("other", NOW - HOUR, { threadId: "thread-other" })
  await syncAccount(deps, accountId)
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

const reopened = () => createGmailSource(config, () => now, deps.apiFor)

async function shownAt(time: string) {
  now = Date.parse(time)
  return (await reopened().peopleMails()).map((mail) => mail.id).sort()
}

async function nextRound(changedIds: Array<string>, deletedIds: Array<string> = []) {
  gmail.history = [{ historyId: "101", changedIds, deletedIds }]
  await syncAccount(deps, accountId)
}

test("a mail put off is away until midnight in Thailand of the chosen day, also when it is older than the window", async () => {
  await reopened().snooze("quote", "2026-12-25")
  expect(await shownAt("2026-12-20T10:00:01+07:00")).toEqual(["other"])
  expect(await shownAt("2026-12-24T23:59:59+07:00")).toEqual(["other"])
  expect(await shownAt("2026-12-25T00:00:00+07:00")).toEqual(["other", "quote"])
  expect(await shownAt("2026-12-25T23:59:59+07:00")).toEqual(["other", "quote"])
})

test("a mail that is back stays as long as a new one: the window counts from the chosen day", async () => {
  await reopened().snooze("quote", "2027-03-01")
  expect(await shownAt("2027-02-28T23:59:59+07:00")).toEqual([])
  expect(await shownAt("2027-03-08T12:00:00+07:00")).toEqual(["quote"])
  expect(await shownAt("2027-03-09T00:00:00+07:00")).toEqual([])
})

test("a mail that is back can be put off again", async () => {
  await reopened().snooze("quote", "2026-12-25")
  expect(await shownAt("2026-12-25T08:00:00+07:00")).toContain("quote")
  await reopened().snooze("quote", "2026-12-28")
  expect(await shownAt("2026-12-25T08:01:00+07:00")).toEqual(["other"])
  expect(await shownAt("2026-12-28T08:00:00+07:00")).toContain("quote")
})

test.each(["2026-12-20", "2026-12-19", "2026-02-30", "25/12/2026", ""])("the day %j is refused and the mail stays", async (day) => {
  await expect(reopened().snooze("quote", day)).rejects.toThrow("after today")
  expect(await shownAt("2026-12-20T10:00:00+07:00")).toEqual(["other", "quote"])
})

test("today is the day in Thailand, not in UTC", async () => {
  now = Date.parse("2026-12-21T00:30:00+07:00")
  await expect(reopened().snooze("quote", "2026-12-21")).rejects.toThrow("after today")
  await reopened().snooze("quote", "2026-12-22")
})

test("a mail no account holds is refused", async () => {
  await expect(reopened().snooze("unknown", "2026-12-25")).rejects.toThrow("not in any connected account")
})

test("with two accounts the day is kept with the account that holds the mail", async () => {
  const second = "second@example.test"
  const secondId = accountIdFor(second)
  saveAccountFile(config.accountsDir, { accountId: secondId, emailAddress: second, tokens: { access_token: "fake" } })
  const others = new FakeGmail([fakeMessage("theirs", { internalDate: String(NOW - HOUR), headers: [] })])
  others.emailAddress = second
  await syncAccount({ ...deps, apiFor: () => others }, secondId)
  await reopened().snooze("quote", "2026-12-25")
  await reopened().snooze("theirs", "2026-12-24")
  const kept = [accountId, secondId].map((id) => withStore(config.dataDir, id, (store) => [...returnDays(store)]))
  expect(kept).toEqual([[["quote", "2026-12-25"]], [["theirs", "2026-12-24"]]])
  expect(await shownAt("2026-12-20T10:00:00+07:00")).toEqual(["other"])
  expect(await shownAt("2026-12-24T10:00:00+07:00")).toEqual(["other", "theirs"])
})

test("the chosen day and the summary survive a full refetch", async () => {
  const insight = { summary: "ขอใบเสนอราคา", kind: "คน", action: "", suspicious: false, version: 3 }
  withStore(config.dataDir, accountId, (store) => saveInsight(store, "quote", insight))
  await reopened().snooze("quote", "2026-12-25")
  gmail.historyFailure = EXPIRED
  await syncAccount(deps, accountId)
  expect(gmail.calls.filter((call) => call === "listMessageIds").length).toBeGreaterThan(1)
  expect(await shownAt("2026-12-24T12:00:00+07:00")).toEqual(["other"])
  expect(await shownAt("2026-12-25T12:00:00+07:00")).toEqual(["other", "quote"])
  const people = await createAiGmailSource(config, () => now).peopleMails()
  expect(people.find((mail) => mail.id === "quote")?.ask).toBe("ขอใบเสนอราคา")
})

test("a mail answered in Gmail while it was away does not come back, also when the answer is older than the window", async () => {
  await reopened().snooze("quote", "2027-01-20")
  put("from-gmail", NOW + DAY, { labelIds: ["SENT"] })
  await nextRound(["from-gmail"])
  expect(await shownAt("2027-01-20T12:00:00+07:00")).toEqual([])
})

test("a mail answered on the page after it came back does not come back again", async () => {
  await reopened().snooze("quote", "2026-12-25")
  expect(await shownAt("2026-12-25T12:00:00+07:00")).toContain("quote")
  await reopened().sendReply("quote", "ok")
  expect(await shownAt("2026-12-25T12:01:00+07:00")).toEqual(["other"])
})

test.each([
  ["trashed", ["INBOX", "TRASH"]],
  ["archived", []],
])("a mail %s in Gmail while it was away does not come back", async (_, labelIds) => {
  await reopened().snooze("quote", "2026-12-25")
  put("quote", NOW - 6 * DAY, { labelIds })
  await nextRound(["quote"])
  expect(await shownAt("2026-12-25T12:00:00+07:00")).toEqual(["other"])
})

test("a mail deleted in Gmail while it was away does not come back", async () => {
  await reopened().snooze("quote", "2026-12-25")
  gmail.messages.delete("quote")
  await nextRound([], ["quote"])
  expect(await shownAt("2026-12-25T12:00:00+07:00")).toEqual(["other"])
})

test("a new mail in the same thread is shown while the older one is away", async () => {
  await reopened().snooze("quote", "2026-12-25")
  put("asks-again", NOW - HOUR)
  await nextRound(["asks-again"])
  expect(await shownAt("2026-12-20T12:00:00+07:00")).toEqual(["asks-again", "other"])
})
