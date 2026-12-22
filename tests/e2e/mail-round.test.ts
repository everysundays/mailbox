import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, expect, test } from "vitest"
import { readInsights } from "@/ai/insights"
import { readAiConfig } from "@/ai/config"
import { workerDeps } from "@/ai/worker"
import { BASE_PATH } from "@/base-path"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { runRound } from "@/gmail/schedule"
import { withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { fakeAi } from "../ai/fake-ai"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "../gmail/fake-gmail"
import { getRaw, startServer } from "../web/served-files"

const MS_PER_MINUTE = 60_000
const HEARTBEAT_MAX_AGE_MS = 20 * MS_PER_MINUTE
const MAIL_ID = "new-mail"
const SUMMARY = "ขอนัดคุยเรื่องเวิร์กช็อปวันอังคาร"
const BODY = "ว่างคุยเรื่องเวิร์กช็อปวันอังคารหน้าไหมครับ"

let root: string
let config: GmailConfig
let accountId: string
let server: Awaited<ReturnType<typeof startServer>> | undefined

function newMail() {
  return fakeMessage(MAIL_ID, {
    internalDate: String(Date.now() - MS_PER_MINUTE),
    headers: [
      { name: "From", value: "Friend <friend@example.test>" },
      { name: "Subject", value: "Workshop" },
    ],
  })
}

function answerFor(prompt: string) {
  if (prompt.includes("Suggest a rule")) return { rule: "keep" }
  if (prompt.includes("Say in Thai")) return { summary: SUMMARY }
  return { kind: "คน", action: "", suspicious: false }
}

async function runWorkerRound() {
  const gmail = new FakeGmail([newMail()])
  gmail.bodies.set(MAIL_ID, BODY)
  const ai = fakeAi(answerFor)
  const deps = workerDeps(
    { config, apiFor: () => gmail },
    ai.runner,
    readAiConfig({}),
    () => undefined
  )
  return runRound(deps)
}

beforeAll(async () => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-e2e-"))
  const dirs = {
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  }
  config = readGmailConfig(dirs)
  accountId = accountIdFor(FAKE_ADDRESS)
  saveAccountFile(config.accountsDir, {
    accountId,
    emailAddress: FAKE_ADDRESS,
    tokens: { access_token: "fake-access" },
  })
  expect((await runWorkerRound()).state).toBe("done")
  server = await startServer("npm", () => ["start"], {
    ...dirs,
    HOST: "127.0.0.1",
    MAILBOX_SOURCE: "gmail",
  })
}, 60_000)

afterAll(() => {
  server?.stop()
  rmSync(root, { recursive: true, force: true })
})

test("one worker round stores the new mail's summary and a fresh heartbeat", () => {
  withStore(config.dataDir, accountId, (store) => {
    expect(readInsights(store).get(MAIL_ID)?.summary).toBe(SUMMARY)
    expect(Date.now() - (store.heartbeatAt() ?? 0)).toBeLessThan(
      HEARTBEAT_MAX_AGE_MS
    )
  })
})

test("the built app shows the summary on the mail page", async () => {
  const page = await getRaw(server?.port ?? 0, `${BASE_PATH}/`)
  expect(page.status).toBe(200)
  expect(page.body).toContain(SUMMARY)
})
