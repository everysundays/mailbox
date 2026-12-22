import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, expect, test } from "vitest"
import { readAiConfig } from "@/ai/config"
import { INSIGHT_VERSION, readInsights, saveInsight } from "@/ai/insights"
import { aiRulesStep } from "@/ai/round"
import { syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { onlySender, senderAddress } from "@/gmail/message"
import type { ScheduleDeps } from "@/gmail/schedule"
import { runRound } from "@/gmail/schedule"
import { withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { AUTOMATED_KINDS, GOVERNMENT_KIND, PROTECTED_KINDS, UNKNOWN_KIND } from "@/mail/archive"
import { PLAIN_INSIGHTS, createGmailSource } from "@/mail/gmail-source"
import { fakeAi } from "../ai/fake-ai"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "./fake-gmail"
import { legacyPath } from "./legacy-files"

const NOW = Date.UTC(2026, 11, 2)
const SHOP = "news@shop.example.test"
const OTHER_ADDRESS = "other@example.test"
const [ADVERT_KIND] = AUTOMATED_KINDS
const MAIN_COMMAND_LOG = `
CREATE TABLE command_log (
  time INTEGER NOT NULL,
  account_id TEXT NOT NULL,
  command TEXT NOT NULL,
  count INTEGER NOT NULL,
  result TEXT NOT NULL,
  cause TEXT
);
INSERT INTO command_log VALUES (1, 'old', 'rule-trash', 2, 'ok', NULL), (2, 'old', 'trash', 0, 'failed', 'quota');
`

let root: string
let config: GmailConfig
let gmail: FakeGmail
let accountId: string
let kinds: Map<string, string>
let whileReading: () => void

function connect(emailAddress: string) {
  const id = accountIdFor(emailAddress)
  saveAccountFile(config.accountsDir, { accountId: id, emailAddress, tokens: { access_token: emailAddress } })
  return id
}

function receive(id: string, from = SHOP, kind = ADVERT_KIND) {
  gmail.messages.set(
    id,
    fakeMessage(id, {
      headers: [
        { name: "From", value: from.includes(" ") ? from : `${id} <${from}>` },
        { name: "Subject", value: `Subject ${id}.` },
      ],
    })
  )
  kinds.set(id, kind)
}

function answerFor(prompt: string) {
  whileReading()
  if (prompt.includes("Say in Thai")) return { summary: "สรุป" }
  const [, id] = /Subject ([\w-]+)\./.exec(prompt) ?? []
  return { kind: kinds.get(id), action: "", suspicious: false }
}

function round(overrides: Partial<ScheduleDeps> = {}, env: Record<string, string> = {}, answer: (prompt: string) => unknown = answerFor) {
  const quiet = () => {}
  return runRound({
    config,
    apiFor: () => gmail,
    now: () => NOW,
    log: quiet,
    applyRules: aiRulesStep(fakeAi(answer).runner, readAiConfig(env), quiet),
    ...overrides,
  })
}

function setRule(rule: string, senderId = SHOP, account = accountId) {
  withStore(config.dataDir, account, (store) => store.setSenderRule(senderId, rule))
}

function removeRule() {
  withStore(config.dataDir, accountId, (store) => store.deleteSenderRule(SHOP))
}

function trashed(from = gmail) {
  return [...from.messages.values()].filter((mail) => mail.labelIds.includes("TRASH")).map((mail) => mail.id)
}

function commandLog() {
  return withStore(config.dataDir, accountId, (store) => store.commandLog())
}

function storedLabels(id: string) {
  return withStore(config.dataDir, accountId, (store) => store.messageById(id)?.labels)
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-rule-trash-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  gmail = new FakeGmail()
  kinds = new Map()
  whileReading = () => {}
  accountId = connect(FAKE_ADDRESS)
  setRule("drop")
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

test("new mail of an always delete sender is trashed within one round and the log says the worker ordered it", async () => {
  await round()
  receive("sale")
  gmail.history = [{ historyId: "101", changedIds: ["sale"], deletedIds: [] }]
  await round()
  expect(trashed()).toEqual(["sale"])
  expect(storedLabels("sale")).toContain("TRASH")
  expect(commandLog()).toEqual([
    { time: NOW, accountId, command: "rule-trash", count: 1, result: "ok", orderedBy: "worker" },
  ])
})

test("a move and an undo ordered from the page are told apart from the worker's", async () => {
  gmail.messages.set("old", fakeMessage("old", { labelIds: [] }))
  await syncAccount({ config, apiFor: () => gmail, now: () => NOW }, accountId)
  const source = createGmailSource(config, () => NOW, () => gmail, () => ADVERT_KIND)
  await source.undoTrash(await source.trashSender(SHOP))
  await source.trashSender("nobody@example.test")
  expect(commandLog().map(({ command, count, orderedBy }) => [command, count, orderedBy])).toEqual([
    ["trash", 1, "page"],
    ["undo", 1, "page"],
    ["trash", 0, "page"],
  ])
})

test("mail of senders without the always delete rule is not touched", async () => {
  setRule("keep", "keep@example.test")
  setRule("look", "look@example.test")
  receive("kept", "keep@example.test")
  receive("shown", "look@example.test")
  receive("unruled", "unruled@example.test")
  receive("sale")
  await round()
  expect(trashed()).toEqual(["sale"])
})

test.each([
  ["another mailbox of the domain", "News <sales@shop.example.test>"],
  ["a longer domain", "News <news@shop.example.test.evil.test>"],
  ["a subdomain", "News <news@mail.shop.example.test>"],
  ["a tagged address", "News <news+you@shop.example.test>"],
  ["a longer name", "News <anews@shop.example.test>"],
  ["the address as the name", `${SHOP} <friend@example.test>`],
  ["the address in angles inside the name", `"News <${SHOP}>" <friend@example.test>`],
  ["a name with an escaped quote", `"News \\" <${SHOP}>" <friend@example.test>`],
  ["a second address", `Friend <friend@example.test>, News <${SHOP}>`],
  ["a second address after it", `News <${SHOP}>, Friend <friend@example.test>`],
  ["a second address after a semicolon", `${SHOP}; friend@example.test`],
  ["two addresses with nothing between them", `News <${SHOP}> <friend@example.test>`],
  ["a comment after the address", `Friend <friend@example.test> (via <${SHOP}>)`],
  ["a comment after a bare address", `friend@example.test (<${SHOP}>)`],
  ["a nested comment before the address", `(a (b) <${SHOP}>) friend@example.test`],
  ["a bracket that never closes", `friend@example.test ( ${SHOP}`],
  ["a quoted text after a bare address", `friend@example.test "<${SHOP}>"`],
  ["an angle that never closes", `Friend <friend@example.test, News <${SHOP}>`],
  ["an angle that never closes around the name", `Friend <friend, News <${SHOP}>`],
  ["a comment that never closes", `friend@example.test (<${SHOP}>`],
  ["a bare address after it", `News <${SHOP}> friend@example.test`],
  ["a bare address before it", `friend@example.test <${SHOP}>`],
  ["a second address between comments with escapes", `News <${SHOP}>, (\\)") friend@example.test ("\\()`],
  ["a second address with a space before its at sign", `"friend" @example.test, ${SHOP}`],
  ["a quote that never closes", `"Friend <${SHOP}>`],
  ["a quoted mailbox before it", `"friend"@example.test <${SHOP}>`],
])("a sender that only looks like the always delete one is not touched: %s", async (_case, from) => {
  receive("alike", from)
  receive("sale")
  await round()
  expect(trashed()).toEqual(["sale"])
})

test.each([
  ["a quoted name", `"News, the <shop> (daily)" <${SHOP}>`],
  ["a name with a comma and no quotes", `Shop, News <${SHOP}>`],
  ["its own address as the name", `${SHOP} <${SHOP}>`],
  ["its own address in apostrophes as the name", `'${SHOP}' <${SHOP}>`],
  ["a comment", `${SHOP} (News, daily)`],
  ["a comment after the name", `News (daily) <${SHOP}>`],
  ["an at sign in the name", `News @shop <${SHOP}>`],
])("mail of the always delete sender written with %s is trashed", async (_case, from) => {
  receive("sale", from)
  await round()
  expect(trashed()).toEqual(["sale"])
})

test.each([
  [`"News <${SHOP}>" <Friend@Example.test>`, "friend@example.test"],
  [`"News <shop>" <friend>`, "friend"],
  [`"News \\" <${SHOP}>" <friend@example.test>`, "friend@example.test"],
  [`"${SHOP}" friend@example.test`, "friend@example.test"],
  [`News <${SHOP}>`, SHOP],
  [SHOP, SHOP],
  [`Friend <friend@example.test>, News <${SHOP}>`, "friend@example.test"],
  [`"friend.."@example.test, ${SHOP}`, `"friend.."@example.test`],
  [`Friend <friend@example.test, News <${SHOP}>`, "friend@example.test"],
  [`Friend, First <friend@example.test>`, "friend@example.test"],
  [`ชื่อไทย <friend@example.test>`, "friend@example.test"],
  [`<"my friend"@example.test>`, `"my friend"@example.test`],
  ["Mail Delivery", "mail delivery"],
  ["", ""],
])("the sender of %s is %s", (from, address) => {
  expect(senderAddress(from)).toBe(address)
})

test.each([`\\"`, `"`, "(", "<", "<a>", "()", "a@", "a@b ", `("`, "a"])("a long header of %s is read in no time", (part) => {
  const started = performance.now()
  senderAddress(`"${part.repeat(300_000)}`)
  senderAddress(part.repeat(300_000))
  onlySender(`"${part.repeat(300_000)}`)
  onlySender(part.repeat(10_000).slice(0, 9999))
  expect(performance.now() - started).toBeLessThan(1000)
})

test("a rule stored only for another account does not touch this account's mail", async () => {
  removeRule()
  const otherId = connect(OTHER_ADDRESS)
  setRule("drop", SHOP, otherId)
  receive("mine")
  const other = new FakeGmail([fakeMessage("theirs")])
  kinds.set("theirs", ADVERT_KIND)
  await round({ apiFor: (tokens) => (tokens.access_token === OTHER_ADDRESS ? other : gmail) }, {}, (prompt) =>
    prompt.includes("Say in Thai") ? { summary: "สรุป" } : { kind: ADVERT_KIND, action: "", suspicious: false }
  )
  expect(trashed()).toEqual([])
  expect(trashed(other)).toEqual(["theirs"])
})

test("mail the machine has not reached yet is not trashed", async () => {
  receive("first")
  receive("second")
  await round({}, { MAILBOX_AI_MAILS_PER_ROUND: "1" })
  expect(trashed()).toHaveLength(1)
})

test("mail the machine failed to read is not trashed, an older reading of it included", async () => {
  receive("failed")
  receive("reread")
  await syncAccount({ config, apiFor: () => gmail, now: () => NOW }, accountId)
  withStore(config.dataDir, accountId, (store) =>
    saveInsight(store, "reread", {
      summary: "",
      kind: ADVERT_KIND,
      action: "",
      suspicious: false,
      version: INSIGHT_VERSION - 1,
    })
  )
  await round({}, {}, () => {
    throw new Error("claude is logged out")
  })
  expect(gmail.calls).not.toContain("trashMessage")
})

test("government mail is read, kept and leaves the adverts of the same sender to be trashed", async () => {
  receive("notice", SHOP, GOVERNMENT_KIND)
  receive("sale")
  await round()
  expect(withStore(config.dataDir, accountId, readInsights).get("notice")?.kind).toBe(GOVERNMENT_KIND)
  expect(trashed()).toEqual(["sale"])
})

test("mail of every protected kind and mail that tries to instruct the AI stay", async () => {
  PROTECTED_KINDS.forEach((kind, index) => receive(`protected-${index}`, SHOP, kind))
  receive("bait")
  receive("sale")
  await round({}, {}, (prompt) => ({
    ...(answerFor(prompt) as Record<string, unknown>),
    ...(prompt.includes("Say in Thai") ? {} : { suspicious: prompt.includes("Subject bait") }),
  }))
  expect(trashed()).toEqual(["sale"])
})

test("mail answered while the round was reading is not trashed", async () => {
  receive("answered")
  receive("sale")
  whileReading = () =>
    gmail.messages.set("reply", fakeMessage("reply", { threadId: "thread-answered", labelIds: ["SENT"] }))
  await round()
  expect(trashed()).toEqual(["sale"])
})

test.each([
  ["removed", removeRule],
  ["changed to keep", () => setRule("keep")],
])("a rule %s in the middle of a round stops the moves that are left", async (_case, change) => {
  receive("one")
  receive("two")
  const trash = gmail.trashMessage.bind(gmail)
  gmail.trashMessage = async (id) => {
    await trash(id)
    change()
  }
  await round()
  expect(trashed()).toHaveLength(1)
  expect(commandLog()).toMatchObject([{ command: "rule-trash", count: 1, result: "ok" }])
})

test.each(["trashMessage", "threadLabels"] as const)(
  "a move Gmail refuses at %s is logged as failed and not marked as trashed",
  async (call) => {
    receive("refused")
    gmail[call] = async () => {
      throw new Error("backend error")
    }
    await round()
    expect(trashed()).toEqual([])
    expect(storedLabels("refused")).not.toContain("TRASH")
    expect(commandLog()).toEqual([
      {
        time: NOW,
        accountId,
        command: "rule-trash",
        count: 0,
        result: "failed",
        cause: expect.stringMatching(/backend error/),
        orderedBy: "worker",
      },
    ])
  }
)

test("a database from before the log said who ordered still opens, reads and takes new lines", () => {
  const old = "0123456789abcdef"
  const dataDir = path.join(root, "before")
  mkdirSync(dataDir)
  const db = new DatabaseSync(legacyPath(dataDir, old))
  db.exec(MAIN_COMMAND_LOG)
  db.close()
  const added = { time: 3, accountId: old, command: "trash", count: 1, result: "ok", orderedBy: "page" } as const
  withStore(dataDir, old, (store) => store.logCommand(added))
  expect(withStore(dataDir, old, (store) => store.commandLog())).toEqual([
    { time: 1, accountId: old, command: "rule-trash", count: 2, result: "ok" },
    { time: 2, accountId: old, command: "trash", count: 0, result: "failed", cause: "quota" },
    added,
  ])
})

function changed(...ids: Array<string>) {
  gmail.history = [{ historyId: "101", changedIds: ids, deletedIds: [] }]
}

test("mail the worker trashed and the owner took back in Gmail stays, new mail of the sender does not", async () => {
  receive("rescued")
  await round()
  expect(trashed()).toEqual(["rescued"])
  await gmail.untrashMessage("rescued")
  receive("next")
  changed("rescued", "next")
  await round()
  await round()
  expect(trashed()).toEqual(["next"])
  expect(storedLabels("rescued")).not.toContain("TRASH")
})

function page() {
  return createGmailSource(config, () => NOW, () => gmail, () => ADVERT_KIND)
}

async function storedOutsideInbox(...ids: Array<string>) {
  ids.forEach((id) => {
    receive(id)
    gmail.messages.set(id, { ...gmail.messages.get(id)!, labelIds: [] })
  })
  await syncAccount({ config, apiFor: () => gmail, now: () => NOW }, accountId)
}

test("mail the page trashed and undo brought back stays while the rule stands", async () => {
  await storedOutsideInbox("undone")
  const batch = await page().trashSender(SHOP)
  expect(batch).toMatchObject({ ids: ["undone"], previousRule: "drop" })
  await page().undoTrash(batch)
  receive("next")
  changed("next")
  await round()
  expect(trashed()).toEqual(["next"])
})

test("mail trashed and undone on the page while the round was moving others stays", async () => {
  await storedOutsideInbox("one", "two")
  const threadLabels = gmail.threadLabels.bind(gmail)
  let ordered = false
  gmail.threadLabels = async (threadId) => {
    if (!ordered) {
      ordered = true
      await page().undoTrash(await page().trashSender(SHOP))
    }
    return threadLabels(threadId)
  }
  await round()
  expect(trashed()).toEqual([])
})

test("an undo that failed half way leaves what came back alone", async () => {
  await storedOutsideInbox("one", "two")
  const batch = await page().trashSender(SHOP)
  const untrash = gmail.untrashMessage.bind(gmail)
  let calls = 0
  gmail.untrashMessage = async (id) => {
    calls += 1
    if (calls > 1) throw new Error("quota")
    await untrash(id)
  }
  await expect(page().undoTrash(batch)).rejects.toThrow(/after 1 moved/)
  await round()
  expect(trashed()).toHaveLength(1)
})

test("mail in the trash before the app remembered its moves stays once taken back", async () => {
  receive("earlier")
  gmail.messages.set("earlier", { ...gmail.messages.get("earlier")!, labelIds: ["TRASH"] })
  await round()
  await gmail.untrashMessage("earlier")
  changed("earlier")
  await round()
  expect(gmail.calls).not.toContain("trashMessage")
})

test("a move Gmail refused is tried again in the next round", async () => {
  receive("refused")
  const trash = gmail.trashMessage.bind(gmail)
  gmail.trashMessage = async () => {
    throw new Error("backend error")
  }
  await round()
  gmail.trashMessage = trash
  await round()
  expect(trashed()).toEqual(["refused"])
  expect(commandLog().map(({ count, result }) => [count, result])).toEqual([[0, "failed"], [1, "ok"]])
})

const TOO_MANY = Object.assign(new Error("Too many requests"), { status: 429 })

function forbidden(domain: string) {
  return Object.assign(new Error(`403 of ${domain}`), {
    status: 403,
    response: { status: 403, data: { error: { code: 403, errors: [{ domain, reason: "some reason" }] } } },
  })
}

test.each([
  ["429 at trashMessage", "trashMessage", TOO_MANY],
  ["429 at threadLabels", "threadLabels", TOO_MANY],
  ["a 403 of the quota", "trashMessage", forbidden("usageLimits")],
] as const)("%s stops the moves of the round, and the next round takes the rest", async (_case, call, limit) => {
  const ids = ["one", "two", "three"]
  ids.forEach((id) => receive(id))
  const answer = gmail[call].bind(gmail)
  let asked = 0
  gmail[call] = async (id: string) => {
    asked += 1
    if (asked === 2) throw limit
    return answer(id) as never
  }
  await round()
  expect(asked).toBe(2)
  expect(trashed()).toHaveLength(1)
  expect(commandLog().map(({ count, result }) => [count, result])).toEqual([[1, "ok"], [0, "failed"]])
  await round()
  expect(trashed()).toEqual(ids)
})

test("a refusal that is not about the quota does not stop the other moves", async () => {
  receive("one")
  receive("two")
  const trash = gmail.trashMessage.bind(gmail)
  let asked = 0
  gmail.trashMessage = async (id) => {
    asked += 1
    if (asked === 1) throw forbidden("global")
    await trash(id)
  }
  await round()
  expect(trashed()).toHaveLength(1)
})

function readBefore(kind: string) {
  const isCurrent = (id: string) => id === "current"
  return createGmailSource(config, () => NOW, () => gmail, () => kind, { ...PLAIN_INSIGHTS, isCurrent })
}

async function storedFrom(sender: string) {
  await storedOutsideInbox("outdated", "current")
  withStore(config.dataDir, accountId, (store) =>
    ["outdated", "current"].forEach((id) => store.upsertMessage({ ...store.messageById(id)!, sender }))
  )
}

test.each(["tax@rd.go.th", "news@go.th", "info@army.mil.th", "info@mil.th", "Tax <Tax@RD.GO.TH>"])(
  "clearing the government sender %s leaves mail with an outdated reading, and takes the rest",
  async (sender) => {
    await storedFrom(sender)
    const source = readBefore(ADVERT_KIND)
    const { senders } = await source.archiveSenders()
    expect(senders).toMatchObject([{ kind: ADVERT_KIND, count: 2, kept: 1, unsubscribe: { guarded: false } }])
    expect((await source.trashSender(senderAddress(sender))).ids).toEqual(["current"])
    expect(trashed()).toEqual(["current"])
  }
)

test.each([SHOP, "news@cargo.th", "news@go.th.example.test", "go.th@example.test", "news@shop.co.th"])(
  "clearing %s takes mail with an outdated reading too",
  async (sender) => {
    await storedFrom(sender)
    const source = readBefore(ADVERT_KIND)
    expect((await source.archiveSenders()).senders).toMatchObject([{ count: 2, kept: 0 }])
    await source.trashSender(sender)
    expect(trashed()).toEqual(["outdated", "current"])
  }
)

test("clearing a sender leaves mail with no reading", async () => {
  await storedFrom(SHOP)
  expect((await readBefore(UNKNOWN_KIND).trashSender(SHOP)).ids).toEqual([])
  expect(trashed()).toEqual([])
})
