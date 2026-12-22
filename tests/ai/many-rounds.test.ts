import { mkdtempSync, rmSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { readAiConfig } from "@/ai/config"
import { readGuesses, readInsights } from "@/ai/insights"
import { aiReadingStep, aiRulesStep } from "@/ai/round"
import type { AiRunner } from "@/ai/runner"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { databasePath } from "@/gmail/database"
import { runRound } from "@/gmail/schedule"
import { withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { healthReport } from "@/health/report"
import { FakeGmail, fakeMessage } from "../gmail/fake-gmail"
import { VirtualClock } from "../virtual-clock"

const START = Date.UTC(2026, 11, 22)
const SECOND = 1000
const MINUTE = 60 * SECOND
const DAY = 24 * 60 * MINUTE
const INTERVAL = 15 * MINUTE
const GMAIL_MS = 120
const LARGEST = Number(process.env.MAILBOX_TEST_MAILS ?? 3000)
const SIZES = [LARGEST, 800, 400, 50, 10, 3, 1]
const LETTERS = "abcdefghij"

interface Claude {
  secondsPerCall: number
  failShare: number
  isDown?: (round: number) => boolean
}

interface RoundSeen {
  unread: number
  stored: number
  calls: number
  sortCalls: number
  minutes: number
  waitingNew: number
}

let root: string
let config: GmailConfig
let clock: VirtualClock
let mailboxes: Map<string, FakeGmail>
let arrivals: Array<{ id: string; round: number }>
let readIn: Map<string, number>
let random: () => number

function randomFrom(seed: number) {
  let state = seed
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
    return state / 0x7fffffff
  }
}

function words(index: number) {
  return [...String(index)].map((digit) => LETTERS[Number(digit)]).join("")
}

function mailOf(id: string, index: number, date: number) {
  return fakeMessage(id, {
    internalDate: String(date),
    labelIds: ["CATEGORY_UPDATES"],
    snippet: "x".repeat(200),
    headers: [
      { name: "From", value: `Sender <sender-${index % 300}@example.test>` },
      { name: "Subject", value: `Subject of mail ${words(index % 3 === 0 ? index % 60 : index)}` },
    ],
  })
}

function connect(name: string, size: number) {
  const accountId = accountIdFor(`${name}@example.test`)
  saveAccountFile(
    config.accountsDir,
    { accountId, emailAddress: `${name}@example.test`, tokens: { access_token: name } },
    START
  )
  const gmail = new FakeGmail(
    Array.from({ length: size }, (_, index) => mailOf(`${name}-${index}`, index, START - (8 + index / 50) * DAY))
  )
  gmail.pageSize = 500
  const getMessage = gmail.getMessage.bind(gmail)
  gmail.getMessage = async (id) => {
    await clock.pause(GMAIL_MS)
    return getMessage(id)
  }
  mailboxes.set(accountId, gmail)
}

function arrive(round: number) {
  mailboxes.forEach((gmail, accountId) => {
    const id = `new-${round}-${accountId}`
    gmail.messages = new Map([[id, mailOf(id, round, clock.now())], ...gmail.messages])
    gmail.historyId = String(Number(gmail.historyId) + 1)
    gmail.history = [{ historyId: gmail.historyId, changedIds: [id], deletedIds: [] }]
    arrivals.push({ id, round })
  })
}

function answerTo(prompt: string) {
  if (prompt.includes("Say in Thai")) return { summary: "สรุป" }
  if (!prompt.includes("Sort each numbered email")) return { kind: "โฆษณา", action: "", suspicious: false }
  const lines = prompt.slice(prompt.lastIndexOf("<mail_data>")).match(/^ {2}"\d+"/gm) ?? []
  return Object.fromEntries(lines.map((line) => [JSON.parse(line.trim()) as string, "โฆษณา"]))
}

function claudeOf({ secondsPerCall, failShare, isDown }: Claude, round: number, seen: RoundSeen): AiRunner {
  return async (prompt) => {
    seen.calls += 1
    if (prompt.includes("Sort each numbered email")) seen.sortCalls += 1
    await clock.pause(secondsPerCall * SECOND)
    if (isDown?.(round) || random() < failShare) throw new Error("claude did not answer")
    return JSON.stringify(answerTo(prompt))
  }
}

function look(round: number, seen: RoundSeen) {
  let inGmail = 0
  let read = 0
  mailboxes.forEach((gmail, accountId) =>
    withStore(config.dataDir, accountId, (store) => {
      const known = new Set([...readInsights(store).keys(), ...readGuesses(store).keys()])
      known.forEach((id) => {
        if (!readIn.has(id)) readIn.set(id, round)
      })
      inGmail += gmail.messages.size
      read += known.size
      seen.stored += store.knownIds().size
    })
  )
  seen.unread = inGmail - read
  seen.waitingNew = arrivals.filter(({ id }) => !readIn.has(id)).length
}

async function play(claude: Claude, rounds: number) {
  const history: Array<RoundSeen> = []
  for (let round = 0; round < rounds; round++) {
    const startedAt = clock.now()
    arrive(round)
    const seen = { unread: 0, stored: 0, calls: 0, sortCalls: 0, minutes: 0, waitingNew: 0 }
    const runner = claudeOf(claude, round, seen)
    const log = () => undefined
    const { state } = await clock.run(
      runRound({
        config,
        apiFor: ({ access_token }) => mailboxes.get(accountIdFor(`${access_token}@example.test`)) as FakeGmail,
        now: clock.now,
        pause: clock.pause,
        log,
        readStored: aiReadingStep(runner, readAiConfig({}), log),
        applyRules: aiRulesStep(log),
      })
    )
    expect(state).toBe("done")
    seen.minutes = (clock.now() - startedAt) / MINUTE
    look(round, seen)
    history.push(seen)
    clock.moveTo(startedAt + INTERVAL)
    expect(healthReport(config, "commit", clock.now()).lastRoundAgeSeconds).toBeLessThan(20 * 60)
  }
  return history
}

const roundsWaited = () => arrivals.map(({ id, round }) => (readIn.get(id) ?? Infinity) - round)

function report(name: string, history: Array<RoundSeen>) {
  if (!process.env.MAILBOX_TEST_MAILS) return
  const end = history.findIndex(({ unread, waitingNew }) => unread === waitingNew)
  console.log(
    JSON.stringify({
      name,
      mails: SIZES.reduce((a, b) => a + b),
      roundsToZero: end + 1,
      sortCalls: history.reduce((sum, seen) => sum + seen.sortCalls, 0),
      longestRound: Math.max(...history.map(({ minutes }) => minutes)),
      mostRoundsWaited: Math.max(...roundsWaited()),
      megabytes: statSync(databasePath(config.dataDir)).size / 1024 / 1024,
      memoryMegabytes: process.memoryUsage().rss / 1024 / 1024,
      unread: history.map(({ unread }) => unread).filter((_, index) => index % 5 === 0),
    })
  )
}

const ROUNDS = Math.ceil(LARGEST / 200) + 12

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-rounds-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  clock = new VirtualClock(START)
  mailboxes = new Map()
  arrivals = []
  readIn = new Map()
  random = randomFrom(49)
  SIZES.forEach((size, index) => connect(`account-${index}`, size))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function expectFallingToZero(history: Array<RoundSeen>) {
  const old = history.map(({ unread, waitingNew }) => unread - waitingNew)
  const end = old.indexOf(0)
  expect(end).toBeGreaterThan(0)
  old.slice(1, end + 1).forEach((count, index) => expect(count).toBeLessThan(old[index]))
  expect(old.slice(end)).toEqual(old.slice(end).map(() => 0))
}

test("unread mail falls every round to 0 and new mail is summarised in its own round", async () => {
  const history = await play({ secondsPerCall: 8, failShare: 0 }, ROUNDS)
  report("normal", history)
  expectFallingToZero(history)
  expect(Math.max(...roundsWaited())).toBe(0)
  expect(Math.max(...history.map(({ minutes }) => minutes))).toBeLessThan(15)
  expect(Math.max(...history.map(({ sortCalls }) => sortCalls))).toBeLessThanOrEqual(4)
}, 600_000)

test("with calls of 50 seconds of which one in five fails, unread mail still falls to 0 and no new mail is left behind", async () => {
  const history = await play({ secondsPerCall: 50, failShare: 0.2 }, ROUNDS * 2)
  report("slow and failing", history)
  expectFallingToZero(history)
  expect(Math.max(...history.map(({ minutes }) => minutes))).toBeLessThan(15)
  const waited = arrivals
    .filter(({ round }) => round < ROUNDS * 2 - 10)
    .map(({ id, round }) => (readIn.get(id) ?? Infinity) - round)
  expect(Math.max(...waited)).toBeLessThanOrEqual(10)
  expect(waited.filter((rounds) => rounds > 3).length).toBeLessThan(waited.length / 20)
}, 600_000)

test("after claude was down for six hours, new mail is summarised in its own round again and the backlog falls to 0", async () => {
  const downFor = 24
  const history = await play({ secondsPerCall: 20, failShare: 0, isDown: (round) => round < downFor }, downFor + ROUNDS + 30)
  report("down for six hours", history)
  const after = arrivals.filter(({ round }) => round >= downFor)
  expect(Math.max(...after.map(({ id, round }) => (readIn.get(id) ?? Infinity) - round))).toBe(0)
  expect(history.at(-1)?.unread).toBe(0)
}, 600_000)
