import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { readAiConfig } from "@/ai/config"
import { aiRulesStep } from "@/ai/round"
import type { AiRunner } from "@/ai/runner"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { databasePath } from "@/gmail/database"
import { runRound } from "@/gmail/schedule"
import { withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { healthReport, healthResponse } from "@/health/report"
import { FakeGmail, fakeMessage } from "../gmail/fake-gmail"
import { legacyBytes, writeLegacyFile } from "../gmail/legacy-files"

const NOW = Date.UTC(2026, 11, 2)
const MINUTE = 60_000
const COMMIT = "a".repeat(40)
const FIRST = "first@example.test"
const SECOND = "second@example.test"
const REVOKED = "revoked-access"

let root: string
let config: GmailConfig

function connect(emailAddress: string, addedAt = NOW - 90 * MINUTE, access_token = "fake") {
  const accountId = accountIdFor(emailAddress)
  saveAccountFile(config.accountsDir, { accountId, emailAddress, tokens: { access_token } }, addedAt)
  return accountId
}

function fetched(accountId: string, minutesAgo: number) {
  withStore(config.dataDir, accountId, (store) => store.setLastSyncAt(NOW - minutesAgo * MINUTE))
}

function report(now = NOW) {
  return healthReport(config, COMMIT, now)
}

function round(at: number | (() => number), runner: AiRunner, gmail = () => new FakeGmail([fakeMessage("a")])) {
  const log = () => undefined
  return runRound({
    config,
    now: typeof at === "number" ? () => at : at,
    log,
    apiFor: ({ access_token }) => {
      const api = gmail()
      if (access_token === REVOKED) api.failWith = new Error("invalid_grant")
      return api
    },
    applyRules: aiRulesStep(runner, readAiConfig({}), log),
  })
}

const silentClaude: AiRunner = () => Promise.reject(new Error("not logged in"))
const oddClaude: AiRunner = () => Promise.resolve("not the asked shape")

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-health-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

test("a round of up to 30 minutes ago is healthy, an older one is not", () => {
  const accountId = connect(FIRST)
  fetched(accountId, 30)
  expect(report()).toMatchObject({ commit: COMMIT, healthy: true, lastRoundAgeSeconds: 1800 })
  expect(healthResponse(report()).status).toBe(200)
  expect(report(NOW + 1).healthy).toBe(false)
  fetched(accountId, 31)
  expect(report()).toMatchObject({ healthy: false, lastRoundAgeSeconds: 1860 })
  expect(healthResponse(report()).status).toBe(503)
})

test("the answer follows the account that waited longest", () => {
  fetched(connect(FIRST), 1)
  fetched(connect(SECOND), 45)
  expect(report()).toMatchObject({ healthy: false, lastRoundAgeSeconds: 2700 })
})

test("an account whose fetch keeps failing shows, although each round leaves it a heartbeat", async () => {
  connect(FIRST)
  const stuck = connect(SECOND, undefined, REVOKED)
  withStore(config.dataDir, stuck, (store) => store.setLastSyncAt(NOW - 60 * MINUTE))
  await round(NOW, silentClaude)
  expect(withStore(config.dataDir, stuck, (store) => store.heartbeatAt())).toBe(NOW)
  expect(report()).toMatchObject({ healthy: false, lastRoundAgeSeconds: 3600 })
})

test("an account that waits while claude is slow on another one shows, although its heartbeat is fresh", async () => {
  connect(FIRST, NOW - 90 * MINUTE)
  const waiting = connect(SECOND, NOW - 80 * MINUTE)
  fetched(waiting, 15)
  let clock = NOW
  const seen: Array<ReturnType<typeof report>> = []
  const mails = Array.from({ length: 10 }, (_, index) => fakeMessage(`mail-${index}`))
  const slowClaude: AiRunner = () => {
    seen.push(report(clock))
    clock += 2 * MINUTE
    return Promise.reject(new Error("no answer in time"))
  }
  await round(() => clock, slowClaude, () => new FakeGmail(mails))
  const beforeSecondFetch = seen[9]
  expect(beforeSecondFetch).toMatchObject({ healthy: false, lastRoundAgeSeconds: 33 * 60 })
})

test("a held write lock neither delays nor changes the answer", () => {
  const accountId = connect(FIRST)
  fetched(accountId, 1)
  const writer = new DatabaseSync(databasePath(config.dataDir))
  writer.exec("BEGIN IMMEDIATE")
  const startedAt = Date.now()
  const answer = report()
  const took = Date.now() - startedAt
  writer.close()
  expect(answer).toMatchObject({ healthy: true, lastRoundAgeSeconds: 60 })
  expect(took).toBeLessThan(500)
})

test("an account added since the last round counts from when it was added", () => {
  fetched(connect(FIRST), 10)
  connect(SECOND, NOW - 5 * MINUTE)
  expect(report()).toMatchObject({ healthy: true, lastRoundAgeSeconds: 600 })
  expect(report(NOW + 26 * MINUTE).healthy).toBe(false)
})

test("no account, no round yet and unreadable accounts are the same unhealthy answer", () => {
  const nothing = { commit: COMMIT, healthy: false, lastRoundAgeSeconds: null, summarising: "unknown" }
  expect(report()).toEqual(nothing)
  connect(FIRST, NOW)
  expect(report()).toEqual(nothing)
  vi.spyOn(console, "error").mockImplementation(() => undefined)
  expect(healthReport({ ...config, accountsDir: path.join(root, "accounts", `${accountIdFor(FIRST)}.json`) }, COMMIT, NOW)).toEqual(nothing)
})

test("old files that no start has moved yet are the same unhealthy answer, and asking moves nothing", () => {
  const logged = vi.spyOn(console, "error")
  writeLegacyFile(config.dataDir, connect(FIRST))
  const before = legacyBytes(config.dataDir)
  expect(report()).toMatchObject({ healthy: false, lastRoundAgeSeconds: null, summarising: "unknown" })
  expect(readdirSync(config.dataDir)).toEqual(Object.keys(before))
  expect(legacyBytes(config.dataDir)).toEqual(before)
  new DatabaseSync(databasePath(config.dataDir)).close()
  expect(report()).toMatchObject({ healthy: false, lastRoundAgeSeconds: null, summarising: "unknown" })
  expect(logged).not.toHaveBeenCalled()
})

test("the answer has the same four fields whatever the accounts are", async () => {
  connect(FIRST)
  connect(SECOND)
  await round(NOW, oddClaude)
  const body = await healthResponse(report()).text()
  expect(Object.keys(JSON.parse(body))).toEqual(["commit", "healthy", "lastRoundAgeSeconds", "summarising"])
  for (const secret of [FIRST, SECOND, accountIdFor(FIRST), accountIdFor(SECOND), "Subject"])
    expect(body).not.toContain(secret)
})

test("a round in which every claude call failed says so and stays healthy, until claude answers", async () => {
  connect(FIRST)
  await round(NOW, silentClaude)
  expect(report()).toMatchObject({ healthy: true, summarising: "failing" })
  await round(NOW, oddClaude)
  expect(report()).toMatchObject({ healthy: true, summarising: "ok" })
})
