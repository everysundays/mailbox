import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { AccountDeps } from "@/gmail/accounts"
import { connectAccount, syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { withStore } from "@/gmail/store"
import { createGmailSource } from "@/mail/gmail-source"
import { FakeGmail, fakeMessage } from "./fake-gmail"

const NOW = Date.UTC(2026, 11, 2)
const HOUR = 3_600_000
const THREAD = "thread-lunch"

let root: string
let config: GmailConfig
let gmail: FakeGmail
let deps: AccountDeps
let accountId: string

beforeEach(async () => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-answered-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  gmail = new FakeGmail()
  deps = { config, apiFor: () => gmail, now: () => NOW }
  put("asked", 5)
  put("other", 5, { threadId: "thread-other" })
  accountId = await connectAccount(
    deps,
    { authUrl: () => "https://accounts.example.test/auth", exchangeCode: async () => ({ access_token: "fake" }) },
    "code"
  )
  await syncAccount(deps, accountId)
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

function put(id: string, hoursAgo: number, { threadId = THREAD, labelIds = ["INBOX"], from = "friend@example.test" } = {}) {
  gmail.messages.set(
    id,
    fakeMessage(id, {
      threadId,
      labelIds,
      internalDate: String(NOW - hoursAgo * HOUR),
      headers: [
        { name: "From", value: `Friend <${from}>` },
        { name: "Subject", value: id },
      ],
    })
  )
}

async function nextRound(changedIds: Array<string>, deletedIds: Array<string> = []) {
  gmail.history = [{ historyId: "101", changedIds, deletedIds }]
  await syncAccount(deps, accountId)
}

const reopened = () => createGmailSource(config, () => NOW, deps.apiFor)

async function shown() {
  return (await reopened().peopleMails()).map((mail) => mail.id).sort()
}

test("a mail answered on the page is gone when the app is opened again, before and after the next round", async () => {
  await reopened().sendReply("asked", "ok")
  expect(await shown()).toEqual(["other"])
  await nextRound(["sent-0"])
  expect(await shown()).toEqual(["other"])
})

test("a mail answered on the page stays away when the sent reply is deleted in Gmail", async () => {
  await reopened().sendReply("asked", "ok")
  await nextRound([], ["sent-0"])
  expect(await shown()).toEqual(["other"])
})

test("a mail answered in Gmail is gone after the next round", async () => {
  put("from-gmail", 1, { labelIds: ["SENT"] })
  expect(await shown()).toEqual(["asked", "other"])
  await nextRound(["from-gmail"])
  expect(await shown()).toEqual(["other"])
})

test("the thread is back when the person writes again after either kind of reply", async () => {
  put("from-gmail", 3, { labelIds: ["SENT"] })
  put("again", 2)
  await nextRound(["from-gmail", "again"])
  expect(await shown()).toEqual(["again", "other"])

  await reopened().sendReply("again", "ok")
  expect(await shown()).toEqual(["other"])
  put("once-more", 1)
  await nextRound(["sent-0", "once-more"])
  expect(await shown()).toEqual(["once-more", "other"])
})

test("a mail that came before the page reply but was not on the page yet is still shown", async () => {
  put("unseen", 1)
  await reopened().sendReply("asked", "ok")
  gmail.messages.set("sent-0", { ...(await gmail.getMessage("sent-0")), internalDate: String(NOW) })
  await nextRound(["unseen", "sent-0"])
  expect(await shown()).toEqual(["other", "unseen"])
})

test("a page reply to one person of a thread leaves the mail of another person", async () => {
  put("from-bob", 4, { from: "bob@example.test" })
  await nextRound(["from-bob"])
  await reopened().sendReply("from-bob", "ok")
  await nextRound(["sent-0"])
  expect(await shown()).toEqual(["asked", "other"])
})

test("a mail to oneself is not its own answer", async () => {
  put("note", 1, { threadId: "thread-note", labelIds: ["INBOX", "SENT"] })
  await nextRound(["note"])
  expect(await shown()).toEqual(["asked", "note", "other"])
})

test("a reply that Gmail refused leaves the mail on the page", async () => {
  gmail.sendMessage = async () => {
    throw new Error("Gmail answered 503")
  }
  await expect(reopened().sendReply("asked", "ok")).rejects.toThrow("failed")
  expect(await shown()).toEqual(["asked", "other"])
})

test("a sent reply that cannot be recorded is not reported as unsent", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined)
  const send = gmail.sendMessage.bind(gmail)
  gmail.sendMessage = async (raw, threadId) => {
    const id = await send(raw, threadId)
    withStore(config.dataDir, accountId, (store) =>
      vi.spyOn(Object.getPrototypeOf(store), "writeMeta").mockImplementation(() => {
        throw new Error("database is locked")
      })
    )
    return id
  }
  await reopened().sendReply("asked", "ok")
  expect(gmail.sent).toHaveLength(1)
  expect(logged).toHaveBeenCalledOnce()
})
