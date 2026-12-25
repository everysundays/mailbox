import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { runRound, senderRulesStep } from "@/gmail/schedule"
import type { StoredMessage } from "@/gmail/store"
import { saveSenderRules, senderRules, withStore } from "@/gmail/store"
import type { StoredTokens } from "@/gmail/tokens"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { SUSPICIOUS_KIND, UNKNOWN_KIND } from "@/mail/archive"
import { thaiDay } from "@/mail/day"
import { validateRuleChoices, validateSenderId, validateTrashedMails } from "@/mail/gmail-remote"
import { createGmailSource } from "@/mail/gmail-source"
import { OneClickError } from "@/unsubscribe/one-click-error"
import type { OneClickPost } from "@/unsubscribe/one-click-error"
import { FakeGmail, fakeMessage } from "./fake-gmail"

const NEWS = "somchai@letters.example.test"
const NEWS_NAME = "สมชาย ใจดี"
const HOME = "home@example.test"
const WORK = "work@example.test"
const ADVERT = "โฆษณา"
const RECEIPT = "ใบเสร็จ"
const HOUR_MS = 60 * 60 * 1000
const ONE_CLICK = "List-Unsubscribe=One-Click"

let root: string
let config: GmailConfig
let gmails: Map<string, FakeGmail>
let kinds: Map<string, string>
let unread: Set<string>

const kindOf = (message: StoredMessage) => kinds.get(message.id) ?? ADVERT
const apiFor = ({ access_token }: StoredTokens) => gmails.get(String(access_token)) ?? new FakeGmail()
const unsubscribeUrl = (address: string) => `https://letters.example.test/${address}`

interface MailOptions {
  hoursAgo?: number
  header?: string
  labelIds?: Array<string>
  sender?: string
  threadId?: string
}

function put(address: string, id: string, options: MailOptions = {}) {
  const { hoursAgo = 1, header = `<${unsubscribeUrl(address)}>`, labelIds = ["INBOX"], sender = NEWS } = options
  gmails.get(address)?.messages.set(
    id,
    fakeMessage(id, {
      threadId: options.threadId ?? `thread-${id}`,
      labelIds,
      internalDate: String(Date.now() - hoursAgo * HOUR_MS),
      headers: [
        { name: "From", value: `${NEWS_NAME} <${sender}>` },
        { name: "Subject", value: `Subject ${id}` },
        ...(header ? [{ name: "List-Unsubscribe", value: header }] : []),
        ...(header.startsWith("<https") ? [{ name: "List-Unsubscribe-Post", value: ONE_CLICK }] : []),
      ],
    })
  )
}

const trashedIn = (address: string) =>
  [...(gmails.get(address)?.messages.values() ?? [])]
    .filter(({ labelIds }) => labelIds.includes("TRASH"))
    .map(({ id }) => id)

async function sync() {
  for (const address of gmails.keys()) await syncAccount({ config, apiFor }, accountIdFor(address))
}

function openSource(post: OneClickPost = async () => {}) {
  const insights = {
    askOf: (message: StoredMessage) => (unread.has(message.id) ? message.subject : `summary ${message.id}`),
    actionOf: () => "",
    isCurrent: (id: string) => !unread.has(id),
    mayTrashByKind: ({ id }: StoredMessage) => !unread.has(id),
  }
  const fake = vi.fn(post)
  return { post: fake, source: createGmailSource(config, Date.now, apiFor, kindOf, insights, fake) }
}

async function round() {
  await runRound({ config, apiFor, log: () => {}, applyRules: senderRulesStep(kindOf, () => {}) })
}

function arrive(address: string, id: string, options: MailOptions = {}) {
  put(address, id, options)
  const gmail = gmails.get(address)
  if (gmail) gmail.history = [{ historyId: String(Date.now()), changedIds: [id], deletedIds: [] }]
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-sender-choice-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  kinds = new Map()
  unread = new Set()
  gmails = new Map()
  ;[HOME, WORK].forEach((emailAddress) => {
    const gmail = new FakeGmail()
    gmail.emailAddress = emailAddress
    gmails.set(emailAddress, gmail)
    saveAccountFile(config.accountsDir, {
      accountId: accountIdFor(emailAddress),
      emailAddress,
      tokens: { access_token: emailAddress },
    })
  })
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

test("opening a sender lists its mail of every account, newest first, without mail in the trash", async () => {
  put(HOME, "old", { hoursAgo: 24 * 40, labelIds: [] })
  put(WORK, "newest", { hoursAgo: 1 })
  put(HOME, "middle", { hoursAgo: 5 })
  put(HOME, "gone", { hoursAgo: 2, labelIds: ["TRASH"] })
  put(HOME, "other", { sender: "else@letters.example.test" })
  unread.add("middle")
  await sync()
  const { source } = openSource()
  const sender = (await source.newSenders()).find(({ id }) => id === NEWS)
  const mails = await source.senderMails(NEWS)
  expect(sender).toEqual({ id: NEWS, name: NEWS_NAME, count: 3, newest: mails })
  expect(mails.map(({ id, subject, summary }) => [id, subject, summary])).toEqual([
    ["newest", "Subject newest", "summary newest"],
    ["middle", "Subject middle", ""],
    ["old", "Subject old", "summary old"],
  ])
  expect(mails[0].gmailUrl).toContain("thread-newest")
  expect(mails[0].date).toBeGreaterThan(mails[1].date)
})

test("a newsletter that uses a person's name is a new sender, not a person card", async () => {
  put(HOME, "letter")
  await sync()
  const { source } = openSource()
  expect((await source.newSenders()).map(({ name }) => name)).toEqual([NEWS_NAME])
  expect(await source.peopleMails()).toEqual([])
})

test("a sender chosen as a person shows as cards, also mail that comes later, and is never trashed or unsubscribed", async () => {
  put(HOME, "first")
  put(HOME, "archived", { labelIds: [] })
  await sync()
  const { source, post } = openSource()
  await source.saveSenderRules([{ senderId: NEWS, rule: "person" }])
  expect(await source.newSenders()).toEqual([])
  expect(await source.peopleMails()).toMatchObject([{ id: "first", from: NEWS_NAME, account: HOME, ask: "summary first" }])
  arrive(WORK, "later")
  await round()
  expect((await source.peopleMails()).map(({ id }) => id).sort()).toEqual(["first", "later"])
  expect(await source.newSenders()).toEqual([])
  expect([...trashedIn(HOME), ...trashedIn(WORK)]).toEqual([])
  expect(post).not.toHaveBeenCalled()
})

test("a raised sender can be released and is a new sender again, and releasing does not touch a dropped one", async () => {
  put(HOME, "letter")
  put(WORK, "other-letter")
  await sync()
  const { source } = openSource()
  await source.setLowPriority(NEWS, true)
  await source.saveSenderRules([{ senderId: NEWS, rule: "person" }])
  expect((await source.peopleMails()).map(({ raised, lowPriority }) => [raised, lowPriority])).toEqual([
    [true, false],
    [true, false],
  ])
  await source.releaseSender(NEWS)
  expect(await source.peopleMails()).toEqual([])
  expect((await source.newSenders()).map(({ id }) => id)).toEqual([NEWS])
  await source.saveSenderRules([{ senderId: NEWS, rule: "drop" }])
  await source.releaseSender(NEWS)
  expect(senderRules(config.dataDir).get(NEWS)).toBe("drop")
})

test("the card of a sender chosen as a person can be put off to another day", async () => {
  put(HOME, "first")
  await sync()
  const { source } = openSource()
  await source.saveSenderRules([{ senderId: NEWS, rule: "person" }])
  await source.snooze("first", thaiDay(Date.now() + 48 * HOUR_MS))
  expect(await source.peopleMails()).toEqual([])
})

test("a kept sender is not trashed, not unsubscribed and not asked again", async () => {
  put(HOME, "first")
  await sync()
  const { source, post } = openSource()
  await source.saveSenderRules([{ senderId: NEWS, rule: "keep" }])
  arrive(WORK, "later")
  await round()
  expect(await source.newSenders()).toEqual([])
  expect(await source.peopleMails()).toEqual([])
  expect([...trashedIn(HOME), ...trashedIn(WORK)]).toEqual([])
  expect(post).not.toHaveBeenCalled()
})

test("dropping unsubscribes every account and trashes the mail there is and the mail that comes, but not guarded mail", async () => {
  put(HOME, "advert")
  put(HOME, "advert-old", { hoursAgo: 24 * 60, labelIds: [] })
  put(HOME, "receipt")
  put(HOME, "not-read")
  put(HOME, "answered")
  put(HOME, "my-answer", { sender: HOME, labelIds: ["SENT"], threadId: "thread-answered", header: "" })
  put(WORK, "advert-work")
  put(WORK, "other", { sender: "else@letters.example.test" })
  kinds.set("receipt", RECEIPT)
  unread.add("not-read")
  await sync()
  const { source, post } = openSource()

  const { outcomes, kept } = await source.dropSender(NEWS)
  expect(kept).toBe(3)
  expect(outcomes.map(({ account, status }) => [account, status.state]).sort()).toEqual([
    [HOME, "unsubscribed"],
    [WORK, "unsubscribed"],
  ])
  expect(post.mock.calls.flat().sort()).toEqual([unsubscribeUrl(HOME), unsubscribeUrl(WORK)])
  await vi.waitFor(() =>
    expect([trashedIn(HOME), trashedIn(WORK)]).toEqual([["advert", "advert-old"], ["advert-work"]])
  )
  expect((await source.newSenders()).map(({ id }) => id)).toEqual(["else@letters.example.test"])
  const log = withStore(config.dataDir, accountIdFor(HOME), (store) => store.commandLog())
  expect(log).toMatchObject([
    { command: "rule-trash", result: "ok", orderedBy: "page" },
    { command: "rule-trash", result: "ok", orderedBy: "page" },
  ])

  kinds.set("receipt-next", RECEIPT)
  kinds.set("not-read", UNKNOWN_KIND)
  arrive(HOME, "advert-next")
  await round()
  arrive(HOME, "receipt-next")
  await round()
  expect(trashedIn(HOME)).toEqual(["advert", "advert-old", "advert-next"])
  expect(trashedIn(WORK)).toEqual(["advert-work"])
})

test("a failed unsubscribe is reported per account and the mail is still dropped", async () => {
  put(HOME, "advert")
  put(WORK, "advert-work")
  await sync()
  const { source } = openSource(async (url) => {
    if (url === unsubscribeUrl(WORK)) throw new OneClickError("http-status", "answered 500")
  })
  const { outcomes } = await source.dropSender(NEWS)
  expect(outcomes.find(({ account }) => account === HOME)?.status.state).toBe("unsubscribed")
  expect(outcomes.find(({ account }) => account === WORK)?.status).toMatchObject({ state: "failed", reason: "http-status" })
  const statuses = withStore(config.dataDir, accountIdFor(WORK), (store) => store.unsubscribeStatuses())
  expect(statuses.get(NEWS)).toMatchObject({ state: "failed" })
  expect(senderRules(config.dataDir).get(NEWS)).toBe("drop")
  await vi.waitFor(() => expect([trashedIn(HOME), trashedIn(WORK)]).toEqual([["advert"], ["advert-work"]]))
})

test("a sender that offers only mail or a link is not contacted and does not count as unsubscribed", async () => {
  put(HOME, "by-mail", { header: "<mailto:stop@letters.example.test>" })
  put(WORK, "no-way", { header: "" })
  await sync()
  const { source, post } = openSource()
  const { outcomes } = await source.dropSender(NEWS)
  expect(post).not.toHaveBeenCalled()
  expect(outcomes.map(({ account, way, status }) => [account, way, status.state]).sort()).toEqual([
    [HOME, "mail", "waiting"],
    [WORK, "none", "failed"],
  ])
  await vi.waitFor(() => expect(trashedIn(WORK)).toEqual(["no-way"]))
})

test.each([
  ["only guarded mail", () => kinds.set("advert", RECEIPT), "guarded"],
  ["only mail the AI has not read", () => ["advert", "bait"].forEach((id) => unread.add(id)), "unknown-kind"],
  ["one suspicious mail among adverts", () => kinds.set("bait", SUSPICIOUS_KIND), "guarded"],
])("a sender with %s is never contacted", async (_name, prepare, reason) => {
  put(HOME, "advert")
  put(HOME, "bait")
  kinds.set("bait", RECEIPT)
  prepare()
  await sync()
  const { source, post } = openSource()
  const { outcomes } = await source.dropSender(NEWS)
  expect(post).not.toHaveBeenCalled()
  expect(outcomes).toMatchObject([{ status: { state: "failed", reason } }])
})

test("mail with two senders gives no link to unsubscribe, stays and is counted", async () => {
  put(HOME, "advert", { sender: `${NEWS}>, Other <other@letters.example.test` })
  await sync()
  const { source, post } = openSource()
  const { outcomes, kept } = await source.dropSender(NEWS)
  expect(kept).toBe(1)
  expect(post).not.toHaveBeenCalled()
  expect(outcomes).toMatchObject([{ status: { state: "failed", reason: "unclear-sender" } }])
})

test("an account whose mail of the sender is already in the trash is unsubscribed too", async () => {
  put(HOME, "advert")
  put(WORK, "deleted-by-hand", { labelIds: ["TRASH"] })
  await sync()
  const { source, post } = openSource()
  const { outcomes, kept } = await source.dropSender(NEWS)
  expect(kept).toBe(0)
  expect(outcomes.map(({ status }) => status.state)).toEqual(["unsubscribed", "unsubscribed"])
  expect(post.mock.calls.flat().sort()).toEqual([unsubscribeUrl(HOME), unsubscribeUrl(WORK)])
})

test("a sender with no address can be opened and decided, and other dropped senders are left to the worker", async () => {
  put(HOME, "blank")
  put(HOME, "other", { sender: "else@letters.example.test" })
  const blank = gmails.get(HOME)?.messages.get("blank")
  if (blank) gmails.get(HOME)?.messages.set("blank", { ...blank, headers: blank.headers.filter(({ name }) => name !== "From") })
  await sync()
  const { source, post } = openSource()
  await source.saveSenderRules([{ senderId: "else@letters.example.test", rule: "drop" }])
  const [sender] = await source.newSenders()
  expect((await source.senderMails(sender.id)).map(({ id }) => id)).toEqual(["blank"])
  expect((await source.dropSender(sender.id)).kept).toBe(1)
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(trashedIn(HOME)).toEqual([])
  expect(post).not.toHaveBeenCalled()
  expect(await source.newSenders()).toEqual([])
})

test("mail Gmail refuses to trash at once is trashed by the next round", async () => {
  put(HOME, "advert")
  await sync()
  const { source } = openSource()
  const gmail = gmails.get(HOME)!
  gmail.failWith = new Error("Gmail answered 503")
  await source.dropSender(NEWS)
  await vi.waitFor(() => expect(gmail.calls).toContain("threadLabels"))
  expect(trashedIn(HOME)).toEqual([])
  gmail.failWith = undefined
  await round()
  expect(trashedIn(HOME)).toEqual(["advert"])
})

test("a mail Gmail answered 404 for does not hold up the rest of a dropped sender", async () => {
  put(HOME, "missing")
  put(HOME, "advert")
  await sync()
  const gmail = gmails.get(HOME)!
  gmail.messages.delete("missing")
  gmail.history = [{ historyId: String(Date.now()), changedIds: ["missing"], deletedIds: [] }]
  await sync()
  const { source } = openSource()
  await source.dropSender(NEWS)
  await vi.waitFor(() => expect(trashedIn(HOME)).toEqual(["advert"]))
})

test("a mail that answers 404 while a dropped sender is being trashed is left alone", async () => {
  put(HOME, "missing")
  await sync()
  const gmail = gmails.get(HOME)!
  saveSenderRules(config.dataDir, [[NEWS, "drop"]])
  const threadLabels = gmail.threadLabels.bind(gmail)
  gmail.threadLabels = async (threadId) => {
    withStore(config.dataDir, accountIdFor(HOME), (store) => store.markGone("missing"))
    return threadLabels(threadId)
  }
  expect(await senderRulesStep(kindOf, () => {})({ config, apiFor }, accountIdFor(HOME))).toEqual({
    trashed: 0,
    kept: 0,
    failed: 0,
  })
  expect(gmail.calls).toContain("threadLabels")
  expect(gmail.calls).not.toContain("trashMessage")
})

test("a sender's newest seven mails come with the list, over all accounts", async () => {
  Array.from({ length: 9 }, (_, i) => put(i % 2 ? HOME : WORK, `m${i}`, { hoursAgo: i + 1 }))
  await sync()
  const [sender] = await openSource().source.newSenders()
  expect(sender.count).toBe(9)
  expect(sender.newest.map(({ id }) => id)).toEqual(["m0", "m1", "m2", "m3", "m4", "m5", "m6"])
})

const labelsOf = (address: string, id: string) => gmails.get(address)?.messages.get(id)?.labelIds

test("trashing all mail of a sender takes every year and account, keeps what unsub keeps, and leaves later mail alone", async () => {
  put(HOME, "new")
  put(HOME, "years-old", { hoursAgo: 24 * 900 })
  put(WORK, "archived", { hoursAgo: 24 * 60, labelIds: [] })
  put(HOME, "receipt")
  put(HOME, "not-read")
  put(HOME, "answered", { threadId: "talk" })
  put(HOME, "my-answer", { threadId: "talk", labelIds: ["SENT"], sender: HOME })
  put(HOME, "other", { sender: "else@letters.example.test" })
  put(HOME, "two-senders", { sender: `${NEWS}>, Else <else@letters.example.test` })
  kinds.set("receipt", RECEIPT)
  unread.add("not-read")
  await sync()
  const { source, post } = openSource()
  const live = (await source.senderMails(NEWS)).length
  const emptied = await source.emptySender(NEWS)
  expect(trashedIn(HOME).sort()).toEqual(["new", "years-old"])
  expect(trashedIn(WORK)).toEqual(["archived"])
  expect([...emptied.ids].sort()).toEqual(["archived", "new", "years-old"])
  expect([...emptied.inboxIds].sort()).toEqual(["new", "years-old"])
  expect(emptied.left).toBe(0)
  expect(emptied.kept).toBe(live - 3)
  expect(post).not.toHaveBeenCalled()
  expect(senderRules(config.dataDir).has(NEWS)).toBe(false)
  arrive(HOME, "later")
  await round()
  expect(labelsOf(HOME, "later")).toEqual(["INBOX"])
  expect((await openSource().source.newSenders()).find(({ id }) => id === NEWS)?.newest.map(({ id }) => id)).toContain("later")
})

test("bringing the mail back returns inbox mail to the Inbox and archived mail to the archive, and it can be trashed again", async () => {
  put(HOME, "new")
  put(HOME, "archived", { labelIds: [] })
  put(HOME, "trashed-before", { labelIds: ["TRASH"] })
  await sync()
  const { source } = openSource()
  const emptied = await source.emptySender(NEWS)
  await source.refillSender({ ...emptied, ids: [...emptied.ids, "unknown"] })
  expect(labelsOf(HOME, "new")).toEqual(["INBOX"])
  expect(labelsOf(HOME, "archived")).toEqual([])
  expect(labelsOf(HOME, "trashed-before")).toEqual(["TRASH"])
  expect((await source.senderMails(NEWS)).map(({ id }) => id).sort()).toEqual(["archived", "new"])
  expect((await source.emptySender(NEWS)).ids).toHaveLength(2)
})

test("a thread answered in Gmail since the last round is kept", async () => {
  put(HOME, "new")
  put(HOME, "answered", { threadId: "talk" })
  await sync()
  put(HOME, "my-answer", { threadId: "talk", labelIds: ["SENT"], sender: HOME })
  const emptied = await openSource().source.emptySender(NEWS)
  expect(emptied).toMatchObject({ ids: ["new"], kept: 1, left: 0 })
  expect(trashedIn(HOME)).toEqual(["new"])
})

test("mail deleted for good in Gmail stops neither the trashing nor the way back", async () => {
  Array.from({ length: 7 }, (_, i) => put(HOME, `m${i}`, { hoursAgo: i + 1 }))
  put(HOME, "archived", { labelIds: [] })
  await sync()
  gmails.get(HOME)?.messages.delete("m5")
  const { source } = openSource()
  const emptied = await source.emptySender(NEWS)
  expect(emptied.ids).toHaveLength(7)
  expect(emptied.left).toBe(0)
  expect(await source.newSenders()).toEqual([])
  gmails.get(HOME)?.messages.delete("m0")
  const refilled = await source.refillSender(emptied)
  expect(refilled.left).toBe(0)
  expect(refilled.ids).toHaveLength(6)
  expect(trashedIn(HOME)).toEqual([])
})

test("when Gmail refuses the newest mail, the sender is still in the list to try again", async () => {
  Array.from({ length: 6 }, (_, i) => put(HOME, `old${i}`, { hoursAgo: 24 * (40 + i) }))
  put(HOME, "new")
  await sync()
  const { source } = openSource()
  const gmail = gmails.get(HOME) as FakeGmail
  const trash = gmail.trashMessage.bind(gmail)
  vi.spyOn(gmail, "trashMessage").mockImplementation(async (id) => {
    if (id === "new") throw new Error("Gmail said 500")
    await trash(id)
  })
  expect((await source.emptySender(NEWS)).left).toBe(1)
  expect((await source.newSenders()).map(({ id, count }) => [id, count])).toEqual([[NEWS, 1]])
})

test("unsub after ย้อน trashes the old mail, but not mail that was taken out of the trash before", async () => {
  put(HOME, "new")
  put(HOME, "old", { hoursAgo: 24 * 400 })
  put(HOME, "wanted", { labelIds: ["TRASH"] })
  await round()
  arrive(HOME, "wanted", { labelIds: ["INBOX"] })
  await sync()
  const { source } = openSource()
  const emptied = await source.emptySender(NEWS)
  expect([...emptied.ids].sort()).toEqual(["new", "old", "wanted"])
  await source.refillSender(emptied)
  expect(trashedIn(HOME)).toEqual([])
  await source.dropSender(NEWS)
  await vi.waitFor(() => expect(trashedIn(HOME).sort()).toEqual(["new", "old"]))
})

test("mail of another sender is never brought back", async () => {
  put(HOME, "new")
  put(HOME, "other", { sender: "else@letters.example.test", labelIds: ["TRASH"] })
  await sync()
  const { source } = openSource()
  await source.refillSender({ senderId: NEWS, ids: ["new", "other"], inboxIds: ["other"] })
  expect(labelsOf(HOME, "other")).toEqual(["TRASH"])
})

test("when Gmail refuses halfway, what was trashed is told apart from what was not", async () => {
  Array.from({ length: 12 }, (_, i) => put(HOME, `m${i}`, { hoursAgo: i + 1 }))
  await sync()
  const { source } = openSource()
  const gmail = gmails.get(HOME)
  const trash = gmail?.trashMessage.bind(gmail)
  vi.spyOn(gmail as FakeGmail, "trashMessage").mockImplementation(async (id) => {
    if (id === "m6") throw new Error("Gmail said 500")
    await trash?.(id)
  })
  const emptied = await source.emptySender(NEWS)
  expect([...emptied.ids].sort()).toEqual(trashedIn(HOME).sort())
  expect(emptied.ids).not.toContain("m6")
  expect(emptied.left).toBe(12 - emptied.ids.length)
  expect(emptied.kept).toBe(0)
  expect((await source.senderMails(NEWS)).length).toBe(emptied.left)
})

test("mail to bring back is validated", () => {
  const good = { senderId: NEWS, ids: ["a"], inboxIds: [] }
  expect(validateTrashedMails({ ...good, kept: 1 })).toEqual(good)
  ;[null, {}, { ...good, ids: [1] }, { ...good, inboxIds: "a" }, { ids: [], inboxIds: [] }].forEach((input) =>
    expect(() => validateTrashedMails(input)).toThrow()
  )
})

test("choices and sender ids from the client are validated", () => {
  expect(validateRuleChoices([{ senderId: NEWS, rule: "person" }])).toEqual([{ senderId: NEWS, rule: "person" }])
  expect(() => validateRuleChoices([{ senderId: NEWS, rule: "friend" }])).toThrow()
  expect(validateSenderId(NEWS)).toBe(NEWS)
  expect(validateSenderId("")).toBe("")
  expect(() => validateSenderId({ senderId: NEWS })).toThrow()
})

const BY_MAIL = "<mailto:stop@letters.example.test>"

test("a sender dropped before the AI read its mail is unsubscribed once it has, and only once", async () => {
  put(HOME, "advert")
  put(WORK, "advert-work")
  unread.add("advert")
  await sync()
  const { source, post } = openSource()
  await source.dropSender(NEWS)
  expect(post.mock.calls).toEqual([[unsubscribeUrl(WORK)]])
  expect(await source.retryUnsubscribes()).toEqual([])
  expect(post).toHaveBeenCalledTimes(1)

  unread.clear()
  expect(await source.retryUnsubscribes()).toMatchObject([{ account: HOME, status: { state: "unsubscribed" } }])
  expect(await source.retryUnsubscribes()).toEqual([])
  expect(post.mock.calls).toEqual([[unsubscribeUrl(WORK)], [unsubscribeUrl(HOME)]])
})

test.each([
  ["guarded", () => kinds.set("advert", RECEIPT)],
  ["suspicious", () => kinds.set("advert", SUSPICIOUS_KIND)],
  ["kept by a later choice", () => saveSenderRules(config.dataDir, [[NEWS, "keep"]])],
])("a sender dropped before the AI read its mail is not contacted when it turns out %s", async (_name, turn) => {
  put(HOME, "advert")
  unread.add("advert")
  await sync()
  const { source, post } = openSource()
  await source.dropSender(NEWS)
  unread.clear()
  turn()
  await source.retryUnsubscribes()
  await source.retryUnsubscribes()
  expect(post).not.toHaveBeenCalled()
})

test("a sender with a receipt read and an advert not read yet is unsubscribed by the advert later", async () => {
  put(HOME, "receipt")
  put(HOME, "advert")
  kinds.set("receipt", RECEIPT)
  unread.add("advert")
  await sync()
  const { source, post } = openSource()
  expect((await source.dropSender(NEWS)).outcomes).toMatchObject([{ status: { state: "failed", reason: "unknown-kind" } }])
  unread.clear()
  await source.retryUnsubscribes()
  expect(post.mock.calls).toEqual([[unsubscribeUrl(HOME)]])
})

test("a refusal of the sender itself is not tried again by the round", async () => {
  put(HOME, "advert")
  await sync()
  const { source, post } = openSource(async () => {
    throw new OneClickError("http-status", "answered 500")
  })
  await source.dropSender(NEWS)
  await source.retryUnsubscribes()
  expect(post).toHaveBeenCalledTimes(1)
})

test("an older mail that unsubscribes at once is used before the newest that asks for a mail", async () => {
  put(HOME, "newest", { header: BY_MAIL })
  put(HOME, "older", { hoursAgo: 30 })
  await sync()
  const { source, post } = openSource()
  expect((await source.dropSender(NEWS)).outcomes).toMatchObject([{ way: "one-click", status: { state: "unsubscribed" } }])
  expect(post.mock.calls).toEqual([[unsubscribeUrl(HOME)]])
})

test("a mail that unsubscribes at once is used as soon as the AI has read it, after one that asks for a mail", async () => {
  put(HOME, "newest", { header: BY_MAIL })
  put(HOME, "older", { hoursAgo: 30 })
  unread.add("older")
  await sync()
  const { source, post } = openSource()
  expect((await source.dropSender(NEWS)).outcomes).toMatchObject([{ way: "mail", status: { state: "waiting" } }])
  await source.retryUnsubscribes()
  expect(post).not.toHaveBeenCalled()
  unread.clear()
  await source.retryUnsubscribes()
  await source.retryUnsubscribes()
  expect(post.mock.calls).toEqual([[unsubscribeUrl(HOME)]])
})

test("a guarded mail that unsubscribes at once is not used", async () => {
  put(HOME, "newest", { header: BY_MAIL })
  put(HOME, "receipt", { hoursAgo: 30 })
  kinds.set("receipt", RECEIPT)
  await sync()
  const { source, post } = openSource()
  expect((await source.dropSender(NEWS)).outcomes).toMatchObject([{ way: "mail", status: { state: "waiting" } }])
  await source.retryUnsubscribes()
  expect(post).not.toHaveBeenCalled()
})

test("a read mail with no way to unsubscribe does not end it for one that unsubscribes at once and is read later", async () => {
  put(HOME, "welcome", { header: "" })
  put(HOME, "advert", { hoursAgo: 5 })
  ;["welcome", "advert"].forEach((id) => unread.add(id))
  await sync()
  const { source, post } = openSource()
  await source.dropSender(NEWS)
  unread.delete("welcome")
  await source.retryUnsubscribes()
  await source.retryUnsubscribes()
  expect(post).not.toHaveBeenCalled()
  unread.clear()
  await source.retryUnsubscribes()
  await source.retryUnsubscribes()
  expect(post.mock.calls).toEqual([[unsubscribeUrl(HOME)]])
})

test("a sender kept while the round unsubscribes another one is not contacted", async () => {
  const other = "else@letters.example.test"
  put(HOME, "advert")
  put(HOME, "other", { sender: other })
  ;["advert", "other"].forEach((id) => unread.add(id))
  await sync()
  const { source, post } = openSource(async () =>
    saveSenderRules(config.dataDir, [
      [NEWS, "keep"],
      [other, "keep"],
    ])
  )
  await source.dropSender(NEWS)
  await source.dropSender(other)
  unread.clear()
  await source.retryUnsubscribes()
  expect(post).toHaveBeenCalledTimes(1)
})

test("an account that is unsubscribed is remembered before the answer for another account comes", async () => {
  put(HOME, "advert")
  put(WORK, "advert-work")
  await sync()
  const { source, post } = openSource((url) => (url === unsubscribeUrl(WORK) ? new Promise<void>(() => {}) : Promise.resolve()))
  void source.dropSender(NEWS)
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2))
  await vi.waitFor(() => {
    const statuses = withStore(config.dataDir, accountIdFor(HOME), (store) => store.unsubscribeStatuses())
    expect(statuses.get(NEWS)?.state).toBe("unsubscribed")
  })
})

test("the round waits with an account whose mail could not be fetched", async () => {
  put(HOME, "advert")
  unread.add("advert")
  await sync()
  const { source, post } = openSource()
  await source.dropSender(NEWS)
  unread.clear()
  const gmail = gmails.get(HOME)!
  gmail.failWith = new Error("Gmail answered 503")
  await sync().catch(() => undefined)
  await source.retryUnsubscribes()
  expect(post).not.toHaveBeenCalled()
  gmail.failWith = undefined
  await sync()
  await source.retryUnsubscribes()
  expect(post).toHaveBeenCalledTimes(1)
})
