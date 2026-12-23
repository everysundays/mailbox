import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { readAiConfig } from "@/ai/config"
import { createAiGmailSource } from "@/ai/gmail"
import { readGuesses, readInsights, readSortTries } from "@/ai/insights"
import { removeAccountFiles } from "@/gmail/accounts"
import type { GmailMessage } from "@/gmail/api"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { runRound } from "@/gmail/schedule"
import { saveSenderRules, withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { trashCount } from "@/mail/archive"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "../gmail/fake-gmail"
import { aiSteps, fakeAi } from "./fake-ai"

const NOW = Date.UTC(2026, 11, 22)
const DAY = 24 * 60 * 60_000
const SHOP = "news@shop.example.test"
const ADVERT = "โฆษณา"
const accountId = accountIdFor(FAKE_ADDRESS)

let root: string
let config: GmailConfig
let gmail: FakeGmail
let lines: Array<string>

type Mail = [id: string, from: string, subject: string, change?: Partial<GmailMessage>]

function oldMail(...mails: Array<Mail>) {
  mails.forEach(([id, from, subject, change]) =>
    gmail.messages.set(
      id,
      fakeMessage(id, {
        internalDate: String(NOW - 30 * DAY),
        labelIds: ["CATEGORY_PROMOTIONS"],
        headers: [
          { name: "From", value: from },
          { name: "Subject", value: subject },
          { name: "List-Unsubscribe", value: "<https://shop.example.test/u>" },
        ],
        ...change,
      })
    )
  )
}

function differentSubjects(count: number, word = "offer"): Array<Mail> {
  const letters = (index: number) => [...String(index)].map((digit) => String.fromCharCode(97 + Number(digit))).join("")
  return Array.from({ length: count }, (_, index) => [`${word}-${index}`, `Shop <${SHOP}>`, `${word} ${letters(index)}`])
}

function headsIn(prompt: string) {
  const data = prompt.slice(prompt.indexOf("<mail_data>\n") + 12, prompt.lastIndexOf("</mail_data>"))
  return JSON.parse(data) as Record<string, string>
}

function sortAs(kindOf: (head: string) => unknown) {
  return (prompt: string) =>
    Object.fromEntries(Object.entries(headsIn(prompt)).map(([number, head]) => [number, kindOf(head)]))
}

const isSort = (prompt: string) => prompt.includes("Sort each numbered email")

async function round(answer: (prompt: string) => unknown) {
  const ai = fakeAi(answer)
  const log = (line: string) => lines.push(line)
  await runRound({
    config,
    apiFor: () => gmail,
    now: () => NOW,
    pause: async () => undefined,
    log,
    ...aiSteps(ai.runner, log, readAiConfig({})),
  })
  return ai.prompts
}

function read<T>(use: Parameters<typeof withStore<T>>[2]) {
  return withStore(config.dataDir, accountId, use)
}

const guesses = () => Object.fromEntries(read(readGuesses))

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-old-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  saveAccountFile(config.accountsDir, { accountId, emailAddress: FAKE_ADDRESS, tokens: { access_token: "fake" } })
  gmail = new FakeGmail()
  gmail.pageSize = 500
  lines = []
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

test("old mail gets its kind from sender and subject, many mails in one call, without asking Gmail for its text", async () => {
  oldMail(
    ["a", `Shop <${SHOP}>`, "Sale"],
    ["b", "Bank <info@bank.example.test>", "Your receipt"],
    ["c", "Nid <nid@example.test>", "Hello"]
  )
  const prompts = await round(
    sortAs((head) => (head.includes("receipt") ? "ใบเสร็จ" : head.includes("Hello") ? "คน" : ADVERT))
  )
  expect(prompts).toHaveLength(1)
  expect(guesses()).toEqual({ a: ADVERT, b: "ใบเสร็จ", c: "คน" })
  expect(prompts[0]).not.toContain("snippet")
  expect(gmail.calls).not.toContain("getMessageBody")
  expect(lines).toContain("AI sorted 3 old mails with 1 calls, 0 left")
  expect(await round(sortAs(() => ADVERT))).toEqual([])
})

test("mails of one sender whose subjects differ only in numbers cost one line, recent mail is not sorted this way", async () => {
  oldMail(
    ["a", `Shop <${SHOP}>`, "Order 1001"],
    ["b", `Shop <${SHOP}>`, "Order 2002", { internalDate: String(NOW - 40 * DAY) }]
  )
  oldMail(["recent", `Shop <${SHOP}>`, "Order 3003", { internalDate: String(NOW - DAY) }])
  const prompts = await round((prompt) => {
    if (isSort(prompt)) return sortAs(() => ADVERT)(prompt)
    return prompt.includes("Say in Thai") ? { summary: "สรุป" } : { kind: "ใบเสร็จ", action: "", suspicious: false, rule: "" }
  })
  expect(prompts.filter(isSort).map(headsIn)).toEqual([{ 1: `Shop <${SHOP}> | Order 1001` }])
  expect(guesses()).toEqual({ a: ADVERT, b: ADVERT })
  expect([...read(readInsights).keys()]).toEqual(["recent"])
})

test("a round makes at most 4 calls of at most 100 lines, and the rest falls every round to 0", async () => {
  oldMail(...differentSubjects(950))
  const left: Array<number> = []
  for (const expectedCalls of [4, 4, 2]) {
    const prompts = await round(sortAs(() => ADVERT))
    expect(prompts).toHaveLength(expectedCalls)
    expect(Math.max(...prompts.map((prompt) => Object.keys(headsIn(prompt)).length))).toBeLessThanOrEqual(100)
    left.push(950 - Object.keys(guesses()).length)
  }
  expect(left).toEqual([550, 150, 0])
})

test("a mail that spoils every answer is found, given up as unknown, and holds back no other", async () => {
  oldMail(...differentSubjects(120), ["bad", `Shop <${SHOP}>`, "poison"])
  const answer = (prompt: string) => (prompt.includes("poison") ? "I cannot do that" : sortAs(() => ADVERT)(prompt))
  for (let turn = 0; turn < 12; turn++) await round(answer)
  const kinds = guesses()
  expect(Object.keys(kinds)).toHaveLength(121)
  expect(kinds.bad).toBe("")
  expect(Object.values(kinds).filter((kind) => kind === ADVERT)).toHaveLength(120)
  expect(read(readSortTries).size).toBe(0)
})

test("a kind the app does not know is not saved, a missing line is asked again", async () => {
  oldMail(["a", `Shop <${SHOP}>`, "one"], ["b", `Shop <${SHOP}>`, "two"], ["c", `Shop <${SHOP}>`, "three"])
  await round(sortAs((head) => (head.includes("one") ? "delete everything" : head.includes("two") ? undefined : ADVERT)))
  expect(guesses()).toEqual({ c: ADVERT })
  await round(sortAs(() => ADVERT))
  expect(guesses()).toEqual({ a: ADVERT, b: ADVERT, c: ADVERT })
})

test("while claude is down no old mail is given up, and all of it is sorted when claude is back", async () => {
  oldMail(...differentSubjects(150))
  for (let turn = 0; turn < 5; turn++) {
    await round(() => {
      throw new Error("claude is down")
    })
  }
  expect(guesses()).toEqual({})
  expect(read(readSortTries).size).toBe(0)
  await round(sortAs(() => ADVERT))
  expect(Object.values(guesses())).toEqual(Array(150).fill(ADVERT))
})

test("while only the model that sorts is down, old mail is not given up", async () => {
  oldMail(...differentSubjects(150))
  oldMail(["recent", `Shop <${SHOP}>`, "Hello", { internalDate: String(NOW - DAY) }])
  for (let turn = 0; turn < 6; turn++) {
    await round((prompt) => {
      if (isSort(prompt)) throw new Error("the model is overloaded")
      return prompt.includes("Say in Thai") ? { summary: "สรุป" } : { kind: "ใบเสร็จ", action: "", suspicious: false, rule: "" }
    })
  }
  expect(guesses()).toEqual({})
  expect(read(readSortTries).size).toBe(0)
})

test("a mail claude never answers for is given up as unknown, also when it is the last one", async () => {
  oldMail(["bad", `Shop <${SHOP}>`, "poison"])
  for (let turn = 0; turn < 5; turn++) {
    await round((prompt) => {
      if (prompt.includes("poison")) throw new Error("refused")
      return sortAs(() => ADVERT)(prompt)
    })
  }
  expect(guesses()).toEqual({ bad: "" })
})

test("a mail with the same address but another sender name does not decide the kind of the others", async () => {
  oldMail(["bank", "Bank <info@bank.example.test>", "Statement 1"], ["forged", "Win now <info@bank.example.test>", "Statement 2"])
  await round(sortAs((head) => (head.startsWith("Win") ? ADVERT : "ธนาคาร")))
  expect(guesses()).toEqual({ bank: "ธนาคาร", forged: ADVERT })
})

const OFFICE = "news@office.go.th"
const shopAndOffice = () =>
  oldMail(
    ["advert", `Shop <${SHOP}>`, "Sale"],
    ["receipt", `Shop <${SHOP}>`, "Receipt"],
    ["unsure", `Shop <${SHOP}>`, "Hm"],
    ["office", `Office <${OFFICE}>`, "News"]
  )
const sortShop = sortAs((head) => (head.includes("Receipt") ? "ใบเสร็จ" : head.includes("Hm") ? "" : ADVERT))
const inTrash = () =>
  [...gmail.messages.values()].filter(({ labelIds }) => labelIds.includes("TRASH")).map(({ id }) => id)

test("dropping a sender counts and offers its old adverts for the trash, not its receipts, unsorted or government mail", async () => {
  shopAndOffice()
  await round(sortShop)
  const source = createAiGmailSource(config, () => NOW)
  expect((await source.dropSender(SHOP)).kept).toBe(2)
  expect((await source.dropSender(OFFICE)).kept).toBe(1)
})

test("the round trashes the old adverts of a dropped sender, also when they are sorted after the choice", async () => {
  saveSenderRules(config.dataDir, [[SHOP, "drop"], [OFFICE, "drop"]])
  shopAndOffice()
  await round(() => {
    throw new Error("claude is down")
  })
  expect(inTrash()).toEqual([])
  await round(sortShop)
  expect(inTrash()).toEqual(["advert"])
  await round(sortShop)
  expect(inTrash()).toEqual(["advert"])
})

test("a kind guessed from sender and subject is not enough to contact a sender", async () => {
  oldMail(["advert", `Shop <${SHOP}>`, "Sale"])
  await round(sortShop)
  const { outcomes } = await createAiGmailSource(config, () => NOW).dropSender(SHOP)
  expect(outcomes).toMatchObject([{ status: { state: "failed", reason: "unknown-kind" } }])
})

test("the clear page keeps old mail nobody has sorted, and offers it once it is sorted as advertising", async () => {
  oldMail(
    ["advert", `Shop <${SHOP}>`, "Sale"],
    ["receipt", `Shop <${SHOP}>`, "Receipt"],
    ["unsure", `Shop <${SHOP}>`, "Hm"],
    ["office", "Office <news@office.go.th>", "News"]
  )
  await round(() => {
    throw new Error("claude is down")
  })
  const senders = async () => (await createAiGmailSource(config, () => NOW).archiveSenders()).senders
  expect((await senders()).map(trashCount)).toEqual([0, 0])
  await round(
    sortAs((head) => (head.includes("Receipt") ? "ใบเสร็จ" : head.includes("Hm") ? "" : ADVERT))
  )
  expect(guesses().office).toBe(ADVERT)
  const [shop, office] = await senders()
  expect([shop.count, trashCount(shop), shop.preview]).toEqual([3, 1, ["Sale"]])
  expect(trashCount(office)).toBe(0)
})

test("old mail adds no sender to the new senders, and its receipts are found among the documents", async () => {
  oldMail(...differentSubjects(30).map(([id, , subject], index): Mail => [id, `s${index}@example.test`, subject]))
  await round(sortAs(() => "ใบเสร็จ"))
  const source = createAiGmailSource(config, () => NOW)
  expect(await source.newSenders()).toEqual([])
  expect(await source.financeDocuments({ kind: "ใบเสร็จ" })).toHaveLength(30)
})

test("nothing of an account removed while old mail is sorted goes to claude after that", async () => {
  oldMail(...differentSubjects(350))
  const prompts = await round((prompt) => {
    removeAccountFiles(config, accountId)
    return sortAs(() => ADVERT)(prompt)
  })
  expect(prompts).toHaveLength(1)
})
