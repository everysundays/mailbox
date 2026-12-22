import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import type { AccountDeps } from "@/gmail/accounts"
import { connectAccount, syncAccount } from "@/gmail/accounts"
import type { GmailMessage } from "@/gmail/api"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import type { OAuthClient } from "@/gmail/oauth"
import { encodeHeaderText, replyMessage } from "@/gmail/reply-message"
import { runRound, senderRulesStep } from "@/gmail/schedule"
import type { StoredMessage } from "@/gmail/store"
import { withStore } from "@/gmail/store"
import { MAX_REPLY_CHARS, validateReply } from "@/mail/gmail-remote"
import { createGmailSource } from "@/mail/gmail-source"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "./fake-gmail"

const NOW = Date.UTC(2026, 11, 2)
const NEWS_SENDER = "news@shop.example.test"
const FRIEND = "friend@example.test"
const ADVERT_KIND = "โฆษณา"
const ARCHIVED = ["UNREAD"]
const ORIGINAL_ID = "<original@example.test>"
const EARLIER_ID = "<earlier@example.test>"
const SHOWN_DRAFT = "ได้ครับ\nส่งให้พรุ่งนี้นะครับ"

let root: string
let config: GmailConfig
let gmail: FakeGmail
let deps: AccountDeps

const fakeOAuth: OAuthClient = {
  authUrl: () => "https://accounts.example.test/auth",
  exchangeCode: async () => ({ access_token: "fake-access" }),
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-commands-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  gmail = new FakeGmail()
  deps = { config, apiFor: () => gmail, now: () => NOW }
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function friendMail(headers: GmailMessage["headers"] = []): GmailMessage {
  return fakeMessage("p", {
    threadId: "thread-lunch",
    headers: [
      { name: "From", value: `Friend <${FRIEND}>` },
      { name: "Subject", value: "นัดกินข้าว" },
      { name: "Message-ID", value: ORIGINAL_ID },
      { name: "References", value: EARLIER_ID },
      ...headers,
    ],
  })
}

async function connected(kindOf: (message: StoredMessage) => string = () => ADVERT_KIND) {
  const accountId = await connectAccount(deps, fakeOAuth, "code")
  await syncAccount(deps, accountId)
  return {
    accountId,
    source: createGmailSource(config, () => NOW, deps.apiFor, kindOf),
    log: () => withStore(config.dataDir, accountId, (store) => store.commandLog()),
  }
}

function decoded(raw: string) {
  const text = Buffer.from(raw, "base64url").toString("utf8")
  const [head, body] = text.split("\r\n\r\n")
  return { head, body: Buffer.from(body, "base64").toString("utf8") }
}

function archived(ids: Array<string>) {
  ids.forEach((id) => gmail.messages.set(id, fakeMessage(id, { labelIds: ARCHIVED })))
}

test("a reply goes from the receiving account, in the same thread, with exactly the shown text", async () => {
  gmail.messages.set("p", friendMail())
  const { source, log } = await connected()
  await source.sendReply("p", SHOWN_DRAFT)
  expect(gmail.sent).toHaveLength(1)
  const [{ raw, threadId }] = gmail.sent
  expect(threadId).toBe("thread-lunch")
  const { head, body } = decoded(raw)
  expect(head).toContain(`From: ${FAKE_ADDRESS}`)
  expect(head).toContain(`To: ${FRIEND}`)
  expect(head).toContain(`In-Reply-To: ${ORIGINAL_ID}`)
  expect(head).toContain(`References: ${EARLIER_ID} ${ORIGINAL_ID}`)
  expect(head).toContain(`Subject: ${encodeHeaderText("Re: นัดกินข้าว")}`)
  expect(body).toBe(SHOWN_DRAFT.replace("\n", "\r\n"))
  expect(log()).toEqual([
    { time: NOW, accountId: expect.any(String), command: "reply", count: 1, result: "ok", orderedBy: "page" },
  ])
})

test("a reply goes to Reply-To when the mail has one", async () => {
  gmail.messages.set("p", friendMail([{ name: "Reply-To", value: "Desk <desk@example.test>" }]))
  const { source } = await connected()
  await source.sendReply("p", "ok")
  expect(decoded(gmail.sent[0].raw).head).toContain("To: desk@example.test")
})

test.each([
  ["two addresses", "Poster <poster@example.test>, List <everyone@example.test>"],
  ["two bare addresses", "poster@example.test, everyone@example.test"],
  ["an address in a comment", "Poster <poster@example.test> (via <everyone@example.test>)"],
  ["a bare address and a comment", "poster@example.test (<everyone@example.test>)"],
  ["a bare address and a quoted text", 'poster@example.test "<everyone@example.test>"'],
  ["an address inside the name", '"List <everyone@example.test>" <poster@example.test>'],
  ["an angle that never closes", "Poster <poster@example.test, List <everyone@example.test>"],
])("a reply goes only to the first address of a Reply-To with %s", async (_case, value) => {
  gmail.messages.set("p", friendMail([{ name: "Reply-To", value }]))
  const { source } = await connected()
  await source.sendReply("p", "ok")
  expect(decoded(gmail.sent[0].raw).head.split("\r\n")).toContain("To: poster@example.test")
})

test("header values built for a reply never carry a line break", () => {
  const message = replyMessage({
    from: "me@example.test",
    to: "you@example.test\r\nBcc: spy@example.test",
    subject: "Hi\nBcc: spy@example.test",
    messageId: "<id@example.test>\r\nX-Injected: 1",
    references: "",
    body: "text",
  })
  const head = message.split("\r\n\r\n")[0]
  expect(head.split("\r\n").some((line) => /^(Bcc|X-Injected):/i.test(line))).toBe(false)
})

test("a subject that already starts with Re: is not prefixed again", () => {
  const message = replyMessage({
    from: "a@example.test",
    to: "b@example.test",
    subject: "RE: plan",
    messageId: "",
    references: "",
    body: "x",
  })
  expect(message).toContain("Subject: RE: plan\r\n")
  expect(message).not.toContain("In-Reply-To")
})

test("the server refuses an empty, missing or oversized reply body", () => {
  expect(() => validateReply({ mailId: "p", body: "   " })).toThrow()
  expect(() => validateReply({ mailId: "", body: "hi" })).toThrow()
  expect(() => validateReply({ mailId: "p" })).toThrow()
  expect(() => validateReply({ mailId: "p", body: "x".repeat(MAX_REPLY_CHARS + 1) })).toThrow()
  expect(validateReply({ mailId: "p", body: SHOWN_DRAFT })).toEqual({ mailId: "p", body: SHOWN_DRAFT })
})

test("a failed send is recorded with its cause and no mail content or address", async () => {
  gmail.messages.set("p", friendMail())
  const { source, log } = await connected()
  gmail.sendMessage = async () => {
    throw new Error(`quota exceeded for ${FRIEND}`)
  }
  await expect(source.sendReply("p", SHOWN_DRAFT)).rejects.toThrow(/sending the reply to mail p failed/)
  const [entry] = log()
  expect(entry).toMatchObject({ command: "reply", count: 0, result: "failed" })
  expect(entry.cause).toMatch(/quota exceeded/)
  const written = JSON.stringify(log())
  expect(written).not.toContain("@")
  expect(written).not.toContain("ส่งให้พรุ่งนี้")
  expect(written).not.toContain("นัดกินข้าว")
})

test("trash moves to the bin, never deletes, and undo brings back every message of that command", async () => {
  archived(["a1", "a2", "a3"])
  const { source, log } = await connected()
  const batch = await source.trashSender(NEWS_SENDER)
  expect(batch.ids.sort()).toEqual(["a1", "a2", "a3"])
  expect([...gmail.messages.keys()].sort()).toEqual(["a1", "a2", "a3"])
  batch.ids.forEach((id) => expect(gmail.messages.get(id)?.labelIds).toContain("TRASH"))
  await source.undoTrash(batch)
  batch.ids.forEach((id) => expect(gmail.messages.get(id)?.labelIds).not.toContain("TRASH"))
  expect(log().map(({ command, count, result }) => ({ command, count, result }))).toEqual([
    { command: "trash", count: 3, result: "ok" },
    { command: "undo", count: 3, result: "ok" },
  ])
})

test("the guard is checked again at trash time, so mail replied to after the list was shown stays", async () => {
  archived(["a1", "a2"])
  const { accountId, source } = await connected()
  expect((await source.archiveSenders()).senders[0].kept).toBe(0)
  gmail.messages.set("reply", fakeMessage("reply", { threadId: "thread-a1", labelIds: ["SENT"] }))
  gmail.history = [{ historyId: "101", changedIds: ["reply"], deletedIds: [] }]
  await syncAccount(deps, accountId)
  const batch = await source.trashSender(NEWS_SENDER)
  expect(batch.ids).toEqual(["a2"])
  expect(gmail.messages.get("a1")?.labelIds).not.toContain("TRASH")
})

test("a failing trash is recorded with its cause", async () => {
  archived(["a1"])
  const { source, log } = await connected()
  gmail.trashMessage = async () => {
    throw new Error("rate limited")
  }
  const batch = await source.trashSender(NEWS_SENDER)
  expect(batch.failure).toMatch(/after 0 moved/)
  const [entry] = log()
  expect(entry).toMatchObject({ command: "trash", count: 0, result: "failed" })
  expect(entry.cause).toMatch(/rate limited/)
  expect(entry.cause).not.toContain("@")
})

test("a drop rule is applied to new mail on every fetch and the round is recorded", async () => {
  archived(["old"])
  const { accountId, log } = await connected()
  withStore(config.dataDir, accountId, (store) => store.setSenderRule(NEWS_SENDER, "drop"))
  const round = { ...deps, log: () => {}, applyRules: senderRulesStep(() => ADVERT_KIND, () => {}) }
  await runRound(round)
  expect(gmail.messages.get("old")?.labelIds).toContain("TRASH")

  gmail.messages.set("new", fakeMessage("new"))
  gmail.history = [{ historyId: "101", changedIds: ["new"], deletedIds: [] }]
  await runRound(round)
  expect(gmail.messages.get("new")?.labelIds).toContain("TRASH")
  expect(log().map(({ command, count }) => ({ command, count }))).toEqual([
    { command: "rule-trash", count: 1 },
    { command: "rule-trash", count: 1 },
  ])
})

test("a drop rule never trashes guarded mail, and a failing rule trash is recorded", async () => {
  archived(["advert", "bill"])
  const { accountId, log } = await connected()
  withStore(config.dataDir, accountId, (store) => store.setSenderRule(NEWS_SENDER, "drop"))
  gmail.trashMessage = async () => {
    throw new Error("backend error")
  }
  const kindOf = (message: StoredMessage) => (message.id === "bill" ? "ธนาคาร" : ADVERT_KIND)
  const counts = await senderRulesStep(kindOf, () => {})(deps, accountId)
  expect(counts).toEqual({ trashed: 0, kept: 1, failed: 1 })
  expect(gmail.messages.get("bill")?.labelIds).not.toContain("TRASH")
  const [entry] = log()
  expect(entry).toMatchObject({ command: "rule-trash", count: 0, result: "failed" })
  expect(entry.cause).toMatch(/backend error/)
})

const OTHER_ADDRESS = "other@example.test"

async function twoAccounts() {
  const first = await connected()
  const profile = gmail.getProfile
  gmail.getProfile = async () => ({ emailAddress: OTHER_ADDRESS, historyId: gmail.historyId })
  const secondId = await connectAccount(deps, fakeOAuth, "code")
  gmail.getProfile = profile
  const logOf = (accountId: string) => withStore(config.dataDir, accountId, (store) => store.commandLog())
  return { source: first.source, logs: () => [logOf(first.accountId), logOf(secondId)] }
}

function brief(entries: Array<{ command: string; count: number; result: string }>) {
  return entries.map(({ command, count, result }) => ({ command, count, result }))
}

test("a trash and an undo that move nothing are still recorded in every connected account", async () => {
  const { source, logs } = await twoAccounts()
  const batch = await source.trashSender(NEWS_SENDER)
  expect(batch.ids).toEqual([])
  await source.undoTrash(batch)
  logs().forEach((log) =>
    expect(brief(log)).toEqual([
      { command: "trash", count: 0, result: "ok" },
      { command: "undo", count: 0, result: "ok" },
    ])
  )
})

test("a reply to mail no account holds is recorded as not found in every connected account and still throws", async () => {
  const { source, logs } = await twoAccounts()
  await expect(source.sendReply("missing", SHOWN_DRAFT)).rejects.toThrow(/mail missing is not in any connected account/)
  logs().forEach(([entry, ...rest]) => {
    expect(rest).toEqual([])
    expect(entry).toMatchObject({ command: "reply", count: 0, result: "failed" })
    expect(entry.cause).toMatch(/not in any connected account/)
  })
  expect(gmail.sent).toEqual([])
})

test("a failing trash names the account by id, never by its address", async () => {
  archived(["a1"])
  const { accountId, source } = await connected()
  gmail.trashMessage = async () => {
    throw new Error("rate limited")
  }
  const batch = await source.trashSender(NEWS_SENDER)
  expect(batch.failure).toContain(accountId)
  expect(batch.failure).not.toContain(FAKE_ADDRESS)
  expect(batch.failure).not.toContain("@")
})
