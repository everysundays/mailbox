import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { AccountDeps } from "@/gmail/accounts"
import { connectAccount, syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import type { OAuthClient } from "@/gmail/oauth"
import { AccountStore, databasePath, withStore } from "@/gmail/store"
import { validateUnsubscribeRequest } from "@/mail/gmail-remote"
import { PERSON_KIND, SUSPICIOUS_KIND } from "@/mail/archive"
import { createGmailSource } from "@/mail/gmail-source"
import type { OneClickPost } from "@/unsubscribe/one-click-error"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "../gmail/fake-gmail"

const NOW = Date.UTC(2026, 11, 2)
const NEWS_SENDER = "news@shop.example.test"
const ADVERT_KIND = "โฆษณา"
const ONE_CLICK_URL = "https://shop.example.test/one-click"

let root: string
let config: GmailConfig
let gmail: FakeGmail
let deps: AccountDeps

const fakeOAuth: OAuthClient = {
  authUrl: () => "https://accounts.example.test/auth",
  exchangeCode: async () => ({ access_token: "fake-access" }),
}

const oneClickMessage = (id: string) =>
  fakeMessage(id, {
    headers: [
      { name: "From", value: `Shop <${NEWS_SENDER}>` },
      { name: "Subject", value: `Sale ${id}` },
      { name: "List-Unsubscribe", value: `<${ONE_CLICK_URL}>` },
      { name: "List-Unsubscribe-Post", value: "List-Unsubscribe=One-Click" },
    ],
  })

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-unsubscribe-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  gmail = new FakeGmail([oneClickMessage("a"), oneClickMessage("b")])
  deps = { config, apiFor: () => gmail, now: () => NOW }
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

async function connected(kindOf?: () => string) {
  const accountId = await connectAccount(deps, fakeOAuth, "code")
  await syncAccount(deps, accountId)
  const post = vi.fn<OneClickPost>(async () => {})
  return { accountId, post, source: createGmailSource(config, () => NOW, deps.apiFor, kindOf, undefined, post) }
}

test("sync stores List-Unsubscribe-Post and the new sender offers one-click", async () => {
  const { accountId, source } = await connected(() => ADVERT_KIND)
  const [stored] = withStore(config.dataDir, accountId, (store) => store.messagesSince(0))
  expect(stored.listUnsubscribePost).toBe("List-Unsubscribe=One-Click")
  const [sender] = await source.newSenders()
  expect(sender.unsubscribe).toEqual({
    guarded: false,
    mailboxes: [{ account: FAKE_ADDRESS, way: "one-click", url: ONE_CLICK_URL }],
  })
})

test("one-click unsubscribe posts once, records the status in the account store and sets drop", async () => {
  const { accountId, source, post } = await connected(() => ADVERT_KIND)
  const result = await source.unsubscribe({ senderId: NEWS_SENDER, accounts: [FAKE_ADDRESS], dropAfter: true })
  expect(post).toHaveBeenCalledExactlyOnceWith(ONE_CLICK_URL)
  expect(result.outcomes).toEqual([
    { account: FAKE_ADDRESS, way: "one-click", status: { state: "unsubscribed", at: NOW } },
  ])
  const statuses = withStore(config.dataDir, accountId, (store) => store.unsubscribeStatuses())
  expect(statuses.get(NEWS_SENDER)).toEqual({ state: "unsubscribed", at: NOW })
  expect(withStore(config.dataDir, accountId, (store) => store.senderRules()).get(NEWS_SENDER)).toBe("drop")
})

test("mail of unknown kind is never unsubscribed and gets no drop rule", async () => {
  const unknown = await connected()
  expect((await unknown.source.newSenders())[0].unsubscribe.guarded).toBe(true)
  await unknown.source.unsubscribe({ senderId: NEWS_SENDER, accounts: [FAKE_ADDRESS], dropAfter: true })
  expect(unknown.post).not.toHaveBeenCalled()
  expect(withStore(config.dataDir, unknown.accountId, (store) => store.senderRules()).size).toBe(0)
})

test.each([PERSON_KIND, SUSPICIOUS_KIND, "ใบเสร็จ"])("mail the AI files as %s is never unsubscribed", async (kind) => {
  const { source, post } = await connected(() => kind)
  expect((await source.newSenders())[0].unsubscribe.guarded).toBe(true)
  await source.unsubscribe({ senderId: NEWS_SENDER, accounts: [FAKE_ADDRESS], dropAfter: false })
  expect(post).not.toHaveBeenCalled()
})

test("a sender Lh replied to is never unsubscribed", async () => {
  gmail.messages.set("sent", fakeMessage("sent", { threadId: "thread-a", labelIds: ["SENT"] }))
  const replied = await connected(() => ADVERT_KIND)
  const result = await replied.source.unsubscribe({ senderId: NEWS_SENDER, accounts: [FAKE_ADDRESS], dropAfter: false })
  expect(replied.post).not.toHaveBeenCalled()
  expect(result.outcomes[0].status).toMatchObject({ state: "failed", reason: "guarded" })
})

test("an existing store gains the List-Unsubscribe-Post column", () => {
  const dataDir = path.join(root, "old")
  new AccountStore(dataDir, "acct").close()
  const db = new DatabaseSync(databasePath(dataDir, "acct"))
  db.exec("ALTER TABLE messages DROP COLUMN list_unsubscribe_post")
  db.close()
  withStore(dataDir, "acct", (store) =>
    store.upsertMessage({
      id: "m",
      threadId: "t",
      sender: NEWS_SENDER,
      subject: "",
      labels: [],
      snippet: "",
      listUnsubscribe: "",
      listUnsubscribePost: "List-Unsubscribe=One-Click",
      date: NOW,
    })
  )
  expect(withStore(dataDir, "acct", (store) => store.messagesSince(0))[0].listUnsubscribePost).toBe(
    "List-Unsubscribe=One-Click"
  )
})

test("unsubscribe requests from the client are validated", () => {
  expect(() => validateUnsubscribeRequest({ senderId: "x", accounts: "all", dropAfter: true })).toThrow()
  expect(() => validateUnsubscribeRequest({ senderId: "", accounts: [], dropAfter: true })).toThrow()
  expect(() => validateUnsubscribeRequest({ senderId: "x", accounts: [], url: "https://evil" })).toThrow()
  expect(validateUnsubscribeRequest({ senderId: "x", accounts: ["a@example.com"], dropAfter: false, url: "https://evil" })).toEqual({
    senderId: "x",
    accounts: ["a@example.com"],
    dropAfter: false,
  })
})
