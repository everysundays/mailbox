import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { readMailSourceName } from "@/config"
import type { AccountDeps } from "@/gmail/accounts"
import { connectAccount, syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import type { OAuthClient } from "@/gmail/oauth"
import { accountIdFor } from "@/gmail/tokens"
import type { StoredMessage } from "@/gmail/store"
import { withStore } from "@/gmail/store"
import { gmailRemoteSource, validateRuleChoices, validateTrashRequest } from "@/mail/gmail-remote"
import { createGmailSource } from "@/mail/gmail-source"
import { gmailThreadUrl } from "@/mail/gmail-link"
import { getMailSource } from "@/mail/index"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "./fake-gmail"

const NOW = Date.UTC(2026, 11, 2)
const NEWS_SENDER = "news@shop.example.test"

let root: string
let config: GmailConfig
let gmail: FakeGmail
let deps: AccountDeps

const fakeOAuth: OAuthClient = {
  authUrl: () => "https://accounts.example.test/auth",
  exchangeCode: async () => ({ access_token: "fake-access" }),
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-source-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  gmail = new FakeGmail([fakeMessage("a"), fakeMessage("b")])
  deps = { config, apiFor: () => gmail, now: () => NOW }
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

const ADVERT_KIND = "โฆษณา"

async function connectedSource(kindOf?: (message: StoredMessage) => string) {
  const accountId = await connectAccount(deps, fakeOAuth, "code")
  await syncAccount(deps, accountId)
  return {
    accountId,
    source: createGmailSource(config, () => NOW, deps.apiFor, kindOf),
  }
}

test("MAILBOX_SOURCE picks fixtures by default and gmail when set", () => {
  expect(readMailSourceName({})).toBe("fixtures")
  expect(readMailSourceName({ MAILBOX_SOURCE: "gmail" })).toBe("gmail")
  expect(() => readMailSourceName({ MAILBOX_SOURCE: "imap" })).toThrow(/imap/)
  expect(
    getMailSource({}, readMailSourceName({ MAILBOX_SOURCE: "gmail" }))
  ).toBe(gmailRemoteSource)
  expect(getMailSource({}, readMailSourceName({}))).not.toBe(gmailRemoteSource)
})

test("gmail source lists account addresses with their status", async () => {
  const { source, accountId } = await connectedSource()
  expect(await source.accounts()).toEqual([
    { id: accountId, address: FAKE_ADDRESS, state: "ok", reason: "Synced", syncing: false },
  ])
})

test("an account connected but not yet synced reads as syncing", async () => {
  const accountId = await connectAccount(deps, fakeOAuth, "code")
  const [account] = await createGmailSource(config, () => NOW).accounts()
  expect(account).toMatchObject({ id: accountId, syncing: true })
})

test("a first sync that fails without an auth error stops reading as syncing", async () => {
  const accountId = await connectAccount(deps, fakeOAuth, "code")
  gmail.failWith = new Error("Gmail answered 503")
  await expect(syncAccount(deps, accountId)).rejects.toThrow()
  gmail.failWith = undefined
  const [account] = await createGmailSource(config, () => NOW).accounts()
  expect(account).toMatchObject({ id: accountId, syncing: false, state: "quiet" })
})

test("an account that needs login links back to connect", async () => {
  const { accountId } = await connectedSource()
  gmail.failWith = Object.assign(new Error("invalid_grant"), {
    response: { data: { error: "invalid_grant" } },
  })
  await syncAccount(deps, accountId)
  const [account] = await createGmailSource(config, () => NOW).accounts()
  expect(account.state).toBe("needs_login")
  expect(account.loginUrl).toBe("/mailbox/api/accounts/connect")
})

test("synced newsletter mail shows as a new sender until a rule is saved", async () => {
  const { source } = await connectedSource()
  const [sender] = await source.newSenders()
  expect(sender).toMatchObject({
    id: NEWS_SENDER,
    count: 2,
    lastSubject: expect.any(String),
  })
  await source.saveSenderRules([{ senderId: NEWS_SENDER, rule: "drop" }])
  expect(await createGmailSource(config, () => NOW).newSenders()).toEqual([])
  expect((await source.autoHandled()).deleted).toBe(2)
})

test("personal inbox mail becomes a person card with plain defaults", async () => {
  gmail.messages.set(
    "p",
    fakeMessage("p", {
      headers: [
        { name: "From", value: "Friend <friend@example.test>" },
        { name: "Subject", value: "Lunch?" },
      ],
    })
  )
  const { source } = await connectedSource()
  const people = await source.peopleMails()
  expect(people).toHaveLength(1)
  expect(people[0]).toMatchObject({
    from: "Friend",
    draft: "",
    account: FAKE_ADDRESS,
    gmailUrl: gmailThreadUrl(FAKE_ADDRESS, "thread-p"),
  })
})

test("rule choices from the client are validated", () => {
  expect(() =>
    validateRuleChoices([{ senderId: "x", rule: "explode" }])
  ).toThrow()
  expect(validateRuleChoices([{ senderId: "x", rule: "keep" }])).toHaveLength(1)
})

const ARCHIVED = ["UNREAD"]

test("gmail archive trashes a sender, keeps replied threads, and undo restores", async () => {
  gmail.messages.clear()
  ;["a1", "a2", "a3"].forEach((id) =>
    gmail.messages.set(id, fakeMessage(id, { labelIds: ARCHIVED }))
  )
  gmail.messages.set(
    "a3-sent",
    fakeMessage("a3-sent", { threadId: "thread-a3", labelIds: ["SENT"] })
  )
  const { source } = await connectedSource(() => ADVERT_KIND)
  const before = await source.archiveSenders()
  const [sender] = before.senders
  expect(sender).toMatchObject({ id: NEWS_SENDER, count: 3, kept: 1, unread: 3 })

  const batch = await source.trashSender(NEWS_SENDER)
  expect(batch.ids.sort()).toEqual(["a1", "a2"])
  expect(gmail.messages.get("a1")?.labelIds).toContain("TRASH")
  expect(gmail.messages.get("a3")?.labelIds).not.toContain("TRASH")
  expect((await source.archiveSenders()).senders[0].count).toBe(1)

  expect(await source.newSenders()).toEqual([])

  await source.undoTrash(batch)
  expect(gmail.messages.get("a1")?.labelIds).not.toContain("TRASH")
  expect(await source.archiveSenders()).toEqual(before)
  expect((await source.newSenders()).map((s) => s.id)).toEqual([NEWS_SENDER])
})

test("gmail trash moves only the mails the page showed", async () => {
  gmail.messages.clear()
  ;["a1", "a2"].forEach((id) =>
    gmail.messages.set(id, fakeMessage(id, { labelIds: ARCHIVED }))
  )
  const { source } = await connectedSource(() => ADVERT_KIND)
  const batch = await source.trashSender(NEWS_SENDER, { alwaysDrop: false, shownIds: ["a1"] })
  expect(batch.ids).toEqual(["a1"])
  expect(gmail.messages.get("a2")?.labelIds).not.toContain("TRASH")
})

test("gmail trash without always drop moves the mail but sets no rule", async () => {
  gmail.messages.clear()
  ;["a1", "a2"].forEach((id) =>
    gmail.messages.set(id, fakeMessage(id, { labelIds: ARCHIVED }))
  )
  const { source } = await connectedSource(() => ADVERT_KIND)
  const batch = await source.trashSender(NEWS_SENDER, { alwaysDrop: false })
  expect(batch.ids.sort()).toEqual(["a1", "a2"])
  expect(gmail.messages.get("a1")?.labelIds).toContain("TRASH")
  expect(await source.newSenders()).toEqual([])
  gmail.messages.set("a3", fakeMessage("a3"))
  gmail.history = [{ historyId: "101", changedIds: ["a3"], deletedIds: [] }]
  await syncAccount(deps, accountIdFor(FAKE_ADDRESS))
  expect(await source.newSenders()).toMatchObject([{ id: NEWS_SENDER, count: 1 }])
  expect(await source.autoHandled()).toEqual({ deleted: 0, kept: 0 })
})

test("trash requests from the client are validated", () => {
  expect(validateTrashRequest({ senderId: "x", alwaysDrop: false })).toEqual({ senderId: "x", alwaysDrop: false })
  const shown = { senderId: "x", alwaysDrop: true, shownIds: ["a"] }
  expect(validateTrashRequest(shown)).toEqual(shown)
  expect(() => validateTrashRequest({ ...shown, shownIds: [1] })).toThrow()
  expect(() => validateTrashRequest({ senderId: "", alwaysDrop: true })).toThrow()
  expect(() => validateTrashRequest({ senderId: "x", alwaysDrop: "no" })).toThrow()
  expect(() => validateTrashRequest("x")).toThrow()
})

test("gmail mail of unknown kind, like a bank, is never trashed", async () => {
  gmail.messages.clear()
  gmail.messages.set(
    "bank1",
    fakeMessage("bank1", {
      labelIds: ARCHIVED,
      headers: [{ name: "From", value: "Bank <alerts@bank.example.test>" }],
    })
  )
  const { source } = await connectedSource()
  const [sender] = (await source.archiveSenders()).senders
  expect(sender).toMatchObject({ count: 1, kept: 1 })
  expect((await source.trashSender("alerts@bank.example.test")).ids).toEqual([])
  expect(gmail.calls).not.toContain("trashMessage")
})

test("a failed trash still returns the ids already moved so they can be undone", async () => {
  gmail.messages.clear()
  ;["a1", "a2"].forEach((id) =>
    gmail.messages.set(id, fakeMessage(id, { labelIds: ARCHIVED }))
  )
  const { source } = await connectedSource(() => ADVERT_KIND)
  const trash = gmail.trashMessage.bind(gmail)
  let calls = 0
  gmail.trashMessage = async (id) => {
    calls += 1
    if (calls > 1) throw new Error("quota")
    await trash(id)
  }
  const batch = await source.trashSender(NEWS_SENDER)
  expect(batch.ids).toHaveLength(1)
  expect(batch.failure).toMatch(/after 1 moved/)
  await source.undoTrash(batch)
  expect(gmail.messages.get(batch.ids[0])?.labelIds).not.toContain("TRASH")
})

test("gmail undo ignores ids that are not trashed mail of that sender", async () => {
  gmail.messages.clear()
  gmail.messages.set("x1", fakeMessage("x1", { labelIds: ARCHIVED }))
  const { source } = await connectedSource(() => ADVERT_KIND)
  await source.undoTrash({ senderId: NEWS_SENDER, ids: ["x1"] })
  expect(gmail.calls).not.toContain("untrashMessage")
})

test("gmail finance documents come from stored mail whose kind is a finance kind", async () => {
  gmail.messages.set(
    "bank",
    fakeMessage("bank", {
      headers: [
        { name: "From", value: "Bank <alerts@bank.example.test>" },
        { name: "Subject", value: "Card statement 2,400" },
      ],
    })
  )
  const { source } = await connectedSource((message) =>
    message.id === "bank" ? "ธนาคาร" : ADVERT_KIND
  )
  const docs = await source.financeDocuments({})
  expect(docs).toEqual([
    expect.objectContaining({ id: "bank", kind: "ธนาคาร", from: "Bank", account: FAKE_ADDRESS }),
  ])
  expect(await source.financeDocuments({ text: "2400" })).toHaveLength(1)
  expect(await source.financeDocuments({ kind: "ภาษี" })).toEqual([])
})

test("open in gmail links of person cards and finance documents name the account of that mail", async () => {
  const address = "me+shop@example.test"
  gmail.emailAddress = address
  gmail.messages.set(
    "p",
    fakeMessage("p", { headers: [{ name: "From", value: "Friend <friend@example.test>" }] })
  )
  const { source } = await connectedSource((message) => (message.id === "p" ? ADVERT_KIND : "ธนาคาร"))
  const expected = (threadId: string) =>
    `https://mail.google.com/mail/?authuser=me%2Bshop%40example.test#all/${threadId}`
  expect((await source.peopleMails()).map((mail) => mail.gmailUrl)).toEqual([expected("thread-p")])
  expect((await source.financeDocuments({})).map((doc) => doc.gmailUrl).sort()).toEqual([
    expected("thread-a"),
    expected("thread-b"),
  ])
})

test("gmail mail of unknown kind yields no finance documents", async () => {
  const { source } = await connectedSource()
  expect(await source.financeDocuments({})).toEqual([])
})

test("mail moved to the bin is not on the mail page, even while its stored labels still say inbox", async () => {
  gmail.messages.clear()
  gmail.messages.set("binned", fakeMessage("binned", { labelIds: ["INBOX", "TRASH"], headers: [] }))
  gmail.messages.set("here", fakeMessage("here", { headers: [] }))
  const { source } = await connectedSource()
  expect((await source.peopleMails()).map((mail) => mail.id)).toEqual(["here"])
})

test("undo lifts the always delete rule before any mail comes back, so a round in between cannot take it again", async () => {
  gmail.messages.clear()
  gmail.messages.set("a1", fakeMessage("a1", { labelIds: ARCHIVED }))
  const { accountId, source } = await connectedSource(() => ADVERT_KIND)
  const batch = await source.trashSender(NEWS_SENDER)
  const ruleNow = () => withStore(config.dataDir, accountId, (store) => store.senderRules().get(NEWS_SENDER))
  expect(ruleNow()).toBe("drop")
  const untrash = gmail.untrashMessage.bind(gmail)
  const rulesSeen: Array<string | undefined> = []
  gmail.untrashMessage = async (id) => {
    rulesSeen.push(ruleNow())
    await untrash(id)
  }
  await source.undoTrash(batch)
  expect(rulesSeen).toEqual([undefined])
})
