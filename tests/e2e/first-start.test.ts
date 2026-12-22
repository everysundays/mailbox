import { execFile } from "node:child_process"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { promisify } from "node:util"
import { afterAll, beforeAll, expect, test } from "vitest"
import { BASE_PATH } from "@/base-path"
import { withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { FakeGmail } from "../gmail/fake-gmail"
import { countRows, legacyBytes, legacyPath, writeLegacyFile } from "../gmail/legacy-files"
import { getRaw, startServer } from "../web/served-files"
import { launchdEnv, makeAppFolder } from "./app-folder"
import { serveGmail } from "./gmail-server"

const run = promisify(execFile)
const MS_PER_MINUTE = 60_000
const ADDRESSES = ["home@example.test", "work@example.test"]
const folder = makeAppFolder({
  GOOGLE_CLIENT_ID: "fake-id",
  GOOGLE_CLIENT_SECRET: "fake-secret",
  GOOGLE_REDIRECT_URI: "http://127.0.0.1/callback",
  MAILBOX_SOURCE: "gmail",
})
const dataDir = path.join(folder.root, "data")

let fake: Awaited<ReturnType<typeof serveGmail>>
let web: Awaited<ReturnType<typeof startServer>> | undefined

function summaryOf(address: string) {
  return `สรุปเดิมของ-${address.split("@")[0]}`
}

function connectWithOldFile(emailAddress: string) {
  const accountId = accountIdFor(emailAddress)
  saveAccountFile(path.join(folder.root, "accounts"), {
    accountId,
    emailAddress,
    tokens: { access_token: "fake-access" },
  })
  writeLegacyFile(dataDir, accountId)
  const db = new DatabaseSync(legacyPath(dataDir, accountId))
  db.prepare("INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    `recent-${accountId}`,
    "thread-recent",
    "Friend <friend@example.test>",
    "Workshop",
    '["INBOX"]',
    "",
    "",
    Date.now() - MS_PER_MINUTE,
    ""
  )
  db.prepare("INSERT INTO meta VALUES (?, ?)").run(
    `ai_insight:recent-${accountId}`,
    JSON.stringify({ summary: summaryOf(emailAddress), kind: "คน", action: "", suspicious: false, version: 2 })
  )
  db.close()
}

beforeAll(async () => {
  fake = await serveGmail(new FakeGmail())
  ADDRESSES.forEach(connectWithOldFile)
})

afterAll(() => {
  web?.stop()
  fake.stop()
  folder.remove()
})

test("the built web and the worker start together on old files, and the page shows the summaries of every account", async () => {
  const before = legacyBytes(dataDir)
  const env = launchdEnv(folder.home, fake.port)
  const [started, worker] = await Promise.all([
    startServer("npm", () => ["start"], { ...env, HOST: "127.0.0.1" }, folder.root),
    run("npm", ["run", "sync:once"], { cwd: folder.root, env }),
  ])
  web = started
  expect(worker.stdout).toContain("round done")
  expect(worker.stdout).not.toContain("failed:")

  const page = await getRaw(web.port, `${BASE_PATH}/`)
  expect(page.status).toBe(200)
  ADDRESSES.forEach((address) => expect(page.body).toContain(summaryOf(address)))

  expect(countRows(dataDir)).toMatchObject({ accounts: 2, messages: 42, shared_rules: 3, command_log: 6 })
  ADDRESSES.map(accountIdFor).forEach((accountId) =>
    withStore(dataDir, accountId, (store) =>
      expect(Date.now() - (store.heartbeatAt() ?? 0)).toBeLessThan(MS_PER_MINUTE)
    )
  )
  expect(legacyBytes(dataDir)).toEqual(before)
}, 60_000)
