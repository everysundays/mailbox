import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { aiUnsubscribeStep, composeStoredReply, createAiGmailSource } from "@/ai/gmail"
import { INSIGHT_VERSION, readAiState, readInsights, saveInsight } from "@/ai/insights"
import { aiRemoteComposer, validateCompose } from "@/ai/remote"
import { GIST_MAX_CHARS, MAX_REPLY_CHARS } from "@/config"
import type { AccountDeps } from "@/gmail/accounts"
import { removeAccountFiles, syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { runRound } from "@/gmail/schedule"
import { hasStore, saveSenderRules, withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { AUTOMATED_KINDS } from "@/mail/archive"
import { exampleComposer } from "@/mail/compose"
import { getComposer } from "@/mail/index"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "../gmail/fake-gmail"
import { aiSteps, fakeAi, readThenRules } from "./fake-ai"

const READERS = 3
const NOW = Date.UTC(2026, 11, 2)
const SHOP_SENDER = "news@shop.example.test"
const FRIEND = "Friend <friend@example.test>"
const AI_SUMMARY = "ขอนัดคุยเรื่องเวิร์กช็อป"
const BILL_ACTION = "จ่ายบิลภายใน 20 ธ.ค."
const FRIEND_BODY = "สวัสดีครับ ว่างคุยเรื่องเวิร์กช็อปวันอังคารหน้าไหมครับ"

let root: string
let config: GmailConfig
let lines: Array<string>

const friendMail = fakeMessage("friend", {
  headers: [
    { name: "From", value: FRIEND },
    { name: "Subject", value: "Workshop" },
  ],
})

function answerFor(prompt: string) {
  if (prompt.includes("Say in Thai")) return { summary: AI_SUMMARY }
  if (prompt.includes("Subject broken")) return "leaked mail text"
  if (prompt.includes("Subject receipt")) return { kind: "ใบเสร็จ", action: BILL_ACTION, suspicious: false }
  if (prompt.includes("Subject bait")) return { kind: "โฆษณา", action: "", suspicious: true }
  if (prompt.includes("Workshop")) return { kind: "คน", action: "", suspicious: false }
  return { kind: "โฆษณา", action: "", suspicious: false }
}

function setUp() {
  const accountId = accountIdFor(FAKE_ADDRESS)
  saveAccountFile(config.accountsDir, {
    accountId,
    emailAddress: FAKE_ADDRESS,
    tokens: { access_token: "fake-access" },
  })
  const gmail = new FakeGmail([
    fakeMessage("plain"),
    fakeMessage("receipt"),
    fakeMessage("bait"),
    fakeMessage("broken"),
    friendMail,
  ])
  const deps: AccountDeps = { config, apiFor: () => gmail, now: () => NOW }
  return { accountId, gmail, deps }
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-ai-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  lines = []
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

test("the scheduler step reads new mail with AI and the drop rule follows its kinds", async () => {
  const { accountId, gmail, deps } = setUp()
  await syncAccount(deps, accountId)
  saveSenderRules(config.dataDir, [[SHOP_SENDER, "drop"]])
  const ai = fakeAi(answerFor)
  const counts = await readThenRules(ai.runner, (line) => lines.push(line))(deps, accountId)
  const trashed = (id: string) => gmail.messages.get(id)?.labelIds.includes("TRASH")
  expect(trashed("plain")).toBe(true)
  expect(trashed("receipt")).toBe(false)
  expect(trashed("bait")).toBe(false)
  expect(trashed("broken")).toBe(false)
  expect(counts).toEqual({ trashed: 1, kept: 3, failed: 0 })
  expect(lines.join("\n")).toMatch(/AI could not read message broken .* <- classify mail broken: the AI answer is not JSON/)
  expect(lines.join("\n")).not.toContain("leaked mail text")
  const insights = withStore(config.dataDir, accountId, readInsights)
  expect(insights.get("bait")?.suspicious).toBe(true)
  expect(insights.has("broken")).toBe(false)
})

test.each(["getMessage", "Say in Thai", "Sort this email"])(
  "an account removed at the step %s leaves nothing of it in the database",
  async (step) => {
    const { accountId, gmail, deps } = setUp()
    const remove = () => {
      if (hasStore(config.dataDir, accountId)) removeAccountFiles(config, accountId)
    }
    const getMessage = gmail.getMessage.bind(gmail)
    gmail.getMessage = async (id) => {
      if (step === "getMessage") remove()
      return getMessage(id)
    }
    const ai = fakeAi((prompt) => {
      if (prompt.includes(step)) remove()
      return answerFor(prompt)
    })
    const log = (line: string) => lines.push(line)
    await runRound({ ...deps, log, ...aiSteps(ai.runner, log) })
    expect(hasStore(config.dataDir, accountId)).toBe(false)
    expect(gmail.calls).not.toContain("trashMessage")
    if (step === "Say in Thai") expect(ai.prompts.filter((prompt) => prompt.includes(step)).length).toBeLessThanOrEqual(READERS)
  }
)

function roundOf(deps: AccountDeps) {
  const log = (line: string) => lines.push(line)
  const { runner } = fakeAi(answerFor)
  return runRound({ ...deps, log, ...aiSteps(runner, log) })
}

test.each([
  ["stops on quota", 429, "failed"],
  ["passes over a mail", 500, "synced"],
])("a round that %s summarises the stored mail and trashes nothing", async (_, status, state) => {
  const { accountId, gmail, deps } = setUp()
  saveSenderRules(config.dataDir, [[SHOP_SENDER, "drop"]])
  const getMessage = gmail.getMessage.bind(gmail)
  gmail.getMessage = async (id) => {
    if (id === "friend") throw Object.assign(new Error("refused"), { status })
    return getMessage(id)
  }
  expect(await roundOf(deps)).toEqual({ state: "done", accounts: [{ accountId, state }] })
  expect(withStore(config.dataDir, accountId, readInsights).get("plain")?.summary).toBe(AI_SUMMARY)
  expect(withStore(config.dataDir, accountId, readAiState)).toBe("ok")
  expect(gmail.calls).not.toContain("trashMessage")
  gmail.getMessage = getMessage
  await roundOf(deps)
  expect(gmail.calls).toContain("trashMessage")
})

test("the heartbeat stays younger than 20 minutes through a round of slow AI calls", async () => {
  const { accountId, gmail, deps } = setUp()
  Array.from({ length: 8 }, (_, index) => `sender-${index}`).forEach((id) =>
    gmail.messages.set(
      id,
      fakeMessage(id, {
        headers: [
          { name: "From", value: `${id}@example.test` },
          { name: "List-Unsubscribe", value: "<https://example.test/u>" },
        ],
      })
    )
  )
  const minute = 60_000
  let clock = NOW
  const ages: Array<number> = []
  const ai = fakeAi((prompt) => {
    const beat = withStore(config.dataDir, accountId, (store) => store.heartbeatAt())
    ages.push((clock - (beat ?? NOW)) / minute)
    clock += (4 * minute) / READERS
    return answerFor(prompt)
  })
  const log = (line: string) => lines.push(line)
  const longRound = { ...config, syncIntervalMinutes: 60 }
  await runRound({ ...deps, config: longRound, now: () => clock, log, ...aiSteps(ai.runner, log) })
  expect((clock - NOW) / minute).toBeGreaterThan(20)
  expect(Math.max(...ages)).toBeLessThan(20)
})

test("each mail is read by AI only once", async () => {
  const { accountId, deps } = setUp()
  await syncAccount(deps, accountId)
  const ai = fakeAi(answerFor)
  const step = readThenRules(ai.runner, (line) => lines.push(line))
  await step(deps, accountId)
  const first = ai.prompts.length
  await step(deps, accountId)
  expect(ai.prompts.length - first).toBe(2)
})

test("the gmail source shows AI summaries, kinds and finance actions", async () => {
  const { accountId, deps } = setUp()
  await syncAccount(deps, accountId)
  await readThenRules(fakeAi(answerFor).runner, (line) => lines.push(line))(deps, accountId)
  const source = createAiGmailSource(config, () => NOW)
  const [person] = await source.peopleMails()
  expect(person).toMatchObject({ from: "Friend", ask: AI_SUMMARY })
  expect((await source.newSenders()).map(({ id }) => id)).toEqual([SHOP_SENDER])
  const mails = await source.senderMails(SHOP_SENDER)
  expect(mails.find(({ id }) => id === "receipt")).toMatchObject({ subject: "Subject receipt", summary: AI_SUMMARY })
  expect(mails.find(({ id }) => id === "broken")).toMatchObject({ subject: "Subject broken", summary: "" })
  expect(await source.financeSummary()).toEqual({
    actions: [{ id: "receipt", from: "Sender receipt", fact: BILL_ACTION, account: FAKE_ADDRESS }],
    filed: 0,
    byKind: [],
  })
  const documents = await source.financeDocuments({})
  expect(documents.map((doc) => [doc.id, doc.kind])).toEqual([["receipt", "ใบเสร็จ"]])
})

test("the clear page keeps government mail read by an older version, other mail and the finance page do not change", async () => {
  const { accountId, gmail, deps } = setUp()
  const from = (value: string) => ({ labelIds: [], headers: [{ name: "From", value }] })
  gmail.messages.clear()
  gmail.messages.set("tax", fakeMessage("tax", from("tax@rd.go.th")))
  gmail.messages.set("sale", fakeMessage("sale", from(SHOP_SENDER)))
  gmail.messages.set("receipt", fakeMessage("receipt", from("bill@example.test")))
  await syncAccount(deps, accountId)
  const [advert] = AUTOMATED_KINDS
  const clearable = async (version: number) => {
    withStore(config.dataDir, accountId, (store) =>
      Object.entries({ tax: advert, sale: advert, receipt: "ใบเสร็จ" }).forEach(([id, kind]) =>
        saveInsight(store, id, { summary: "", kind, action: "", suspicious: false, version })
      )
    )
    const source = createAiGmailSource(config, () => NOW)
    expect((await source.financeDocuments({})).map((doc) => doc.id)).toEqual(["receipt"])
    const { senders } = await source.archiveSenders()
    return senders.filter((sender) => sender.kept === 0).map((sender) => sender.id).sort()
  }
  expect(await clearable(INSIGHT_VERSION)).toEqual([SHOP_SENDER, "tax@rd.go.th"])
  expect(await clearable(INSIGHT_VERSION - 1)).toEqual([SHOP_SENDER])
})

test("the summarizer reads the body of the mail, not the snippet", async () => {
  const { accountId, gmail, deps } = setUp()
  gmail.bodies.set("friend", FRIEND_BODY)
  await syncAccount(deps, accountId)
  const ai = fakeAi(answerFor)
  await readThenRules(ai.runner, (line) => lines.push(line))(deps, accountId)
  const summaryPrompt = ai.prompts.find((prompt) => prompt.includes("Say in Thai") && prompt.includes("Workshop"))
  expect(summaryPrompt).toContain(FRIEND_BODY)
  expect(summaryPrompt).not.toContain("snippet friend")
  expect(lines.join("\n")).not.toContain(FRIEND_BODY)
})

test("a mail with no text body is summarized from its snippet", async () => {
  const { accountId, deps } = setUp()
  await syncAccount(deps, accountId)
  const ai = fakeAi(answerFor)
  await readThenRules(ai.runner, (line) => lines.push(line))(deps, accountId)
  const summaryPrompt = ai.prompts.find((prompt) => prompt.includes("Say in Thai") && prompt.includes("Workshop"))
  expect(summaryPrompt).toContain("snippet friend")
})

test("a recent mail once summarized from the snippet is summarized again from the body, only once", async () => {
  const { accountId, gmail, deps } = setUp()
  gmail.bodies.set("friend", FRIEND_BODY)
  await syncAccount(deps, accountId)
  withStore(config.dataDir, accountId, (store) =>
    saveInsight(store, "friend", { summary: "snippet summary", kind: "คน", action: "", suspicious: false })
  )
  const ai = fakeAi(answerFor)
  const step = readThenRules(ai.runner, (line) => lines.push(line))
  await step(deps, accountId)
  expect(ai.prompts.some((prompt) => prompt.includes("Say in Thai") && prompt.includes(FRIEND_BODY))).toBe(true)
  expect(withStore(config.dataDir, accountId, readInsights).get("friend")?.summary).toBe(AI_SUMMARY)
  const before = ai.prompts.length
  await step(deps, accountId)
  expect(ai.prompts.slice(before).some((prompt) => prompt.includes("Workshop"))).toBe(false)
})

test("a mail whose summary stays too long is saved with its subject and not read again", async () => {
  const { accountId, deps } = setUp()
  await syncAccount(deps, accountId)
  const tooLong = (prompt: string) =>
    prompt.includes("Say in Thai") && prompt.includes("Workshop") ? { summary: "ก".repeat(201) } : answerFor(prompt)
  const ai = fakeAi(tooLong)
  const step = readThenRules(ai.runner, (line) => lines.push(line))
  await step(deps, accountId)
  expect(withStore(config.dataDir, accountId, readInsights).get("friend")?.summary).toBe("Workshop")
  const before = ai.prompts.length
  await step(deps, accountId)
  expect(ai.prompts.slice(before).some((prompt) => prompt.includes("Workshop"))).toBe(false)
})

test("without AI readings the gmail source shows the subject, not the snippet", async () => {
  const { accountId, deps } = setUp()
  await syncAccount(deps, accountId)
  const source = createAiGmailSource(config, () => NOW)
  const [person] = await source.peopleMails()
  expect(person.ask).toBe("Workshop")
  const mails = await source.senderMails(SHOP_SENDER)
  expect(mails.length).toBeGreaterThan(0)
  expect(mails.every(({ summary }) => summary === "")).toBe(true)
})

test("a reply is composed from the stored mail and the gist", async () => {
  const { accountId, deps } = setUp()
  await syncAccount(deps, accountId)
  const ai = fakeAi(() => ({ reply: "Hi, yes, I am free next week." }))
  const reply = await composeStoredReply({ mailId: "friend", gist: "yes free next week" }, config, ai.runner, deps.apiFor)
  expect(reply).toBe("Hi, yes, I am free next week.")
  expect(ai.prompts[0]).toContain("snippet friend")
  await expect(composeStoredReply({ mailId: "missing", gist: "ok" }, config, ai.runner, deps.apiFor)).rejects.toThrow(/missing/)
})

test("a reply is composed from the full body of the mail, not only its subject and snippet", async () => {
  const { accountId, gmail, deps } = setUp()
  gmail.bodies.set("friend", FRIEND_BODY)
  await syncAccount(deps, accountId)
  const ai = fakeAi(() => ({ reply: "ว่างครับ วันอังคารหน้าได้ครับ" }))
  await composeStoredReply({ mailId: "friend", gist: "ว่าง" }, config, ai.runner, deps.apiFor)
  expect(ai.prompts[0]).toContain(FRIEND_BODY)
  expect(ai.prompts[0]).not.toContain("snippet friend")
})

test("fixtures keep the example composer and gmail uses the AI composer", async () => {
  expect(getComposer("fixtures")).toBe(exampleComposer)
  expect(getComposer("gmail")).toBe(aiRemoteComposer)
  const mail = { id: "x", senderId: "", from: "", account: "", ask: "", draft: "เดิม", gmailUrl: "", lowPriority: false, raised: false }
  expect(await aiRemoteComposer.composeReply(mail, "  ")).toBe("เดิม")
  expect(() => validateCompose({ mailId: 1 })).toThrow(/mailId and a gist/)
  expect(validateCompose({ mailId: "x", gist: "ก".repeat(GIST_MAX_CHARS) }).gist).toHaveLength(GIST_MAX_CHARS)
  expect(() => validateCompose({ mailId: "x", gist: "ก".repeat(GIST_MAX_CHARS + 1) })).toThrow(/at most/)
  expect(validateCompose({ mailId: "x", gist: "ก" })).toEqual({ mailId: "x", gist: "ก" })
  expect(validateCompose({ mailId: "x", gist: "ก", previous: "ข" }).previous).toBe("ข")
  expect(() => validateCompose({ mailId: "x", gist: "ก", previous: 1 })).toThrow(/previous reply/)
  expect(() => validateCompose({ mailId: "x", gist: "ก", previous: "ก".repeat(MAX_REPLY_CHARS + 1) })).toThrow(/at most/)
})

test("the round that reads the mail of a sender dropped before it unsubscribes the sender, once over many rounds", async () => {
  const { accountId, gmail, deps } = setUp()
  gmail.messages.clear()
  gmail.messages.set(
    "plain",
    fakeMessage("plain", {
      headers: [
        { name: "From", value: SHOP_SENDER },
        { name: "Subject", value: "Subject plain" },
        { name: "List-Unsubscribe", value: "<https://shop.example.test/u>" },
        { name: "List-Unsubscribe-Post", value: "List-Unsubscribe=One-Click" },
      ],
    })
  )
  await syncAccount(deps, accountId)
  const posted: Array<string> = []
  const post = async (url: string) => {
    posted.push(url)
  }
  const { outcomes } = await createAiGmailSource(config, deps.now, post).dropSender(SHOP_SENDER)
  expect(outcomes).toMatchObject([{ status: { state: "failed", reason: "unknown-kind" } }])
  expect(posted).toEqual([])
  const log = (line: string) => lines.push(line)
  const steps = { ...aiSteps(fakeAi(answerFor).runner, log), retryUnsubscribes: aiUnsubscribeStep(log, post) }
  for (let i = 0; i < 3; i += 1) await runRound({ ...deps, log, ...steps })
  expect(posted).toEqual(["https://shop.example.test/u"])
  expect(gmail.messages.get("plain")?.labelIds).toContain("TRASH")
  expect(lines.filter((line) => line.startsWith("dropped senders"))).toEqual([
    "dropped senders: 1 of 1 mailboxes unsubscribed after the AI read their mail",
  ])
})

test("a mail of a new sender costs two questions to the AI, none of them about a rule", async () => {
  const { gmail, deps } = setUp()
  gmail.messages.clear()
  gmail.messages.set("plain", fakeMessage("plain"))
  const ai = fakeAi(answerFor)
  const log = (line: string) => lines.push(line)
  await runRound({ ...deps, log, ...aiSteps(ai.runner, log) })
  await runRound({ ...deps, log, ...aiSteps(ai.runner, log) })
  expect(ai.prompts).toHaveLength(2)
  expect(ai.prompts.join("\n")).not.toMatch(/rule/i)
})
