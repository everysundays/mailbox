import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import type { AccountDeps } from "@/gmail/accounts"
import { connectAccount, syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { GMAIL_SCOPES, readGmailConfig } from "@/gmail/config"
import type { OAuthClient } from "@/gmail/oauth"
import { createStateStore } from "@/gmail/oauth"
import { finishConnect, startConnect } from "@/gmail/routes"
import { accountStatuses } from "@/gmail/status"
import { recentMessages } from "@/gmail/store"
import { TOKEN_FILE_MODE, listAccountIds, tokenFilePath } from "@/gmail/tokens"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "./fake-gmail"

const FILE_PERMISSION_BITS = 0o777
const FAKE_TOKENS = {
  access_token: "fake-access",
  refresh_token: "fake-refresh",
}
const DAY_MS = 24 * 60 * 60 * 1000

let root: string
let config: GmailConfig
let gmail: FakeGmail
let deps: AccountDeps

const fakeOAuth: OAuthClient = {
  authUrl: (state) => `https://accounts.example.test/auth?state=${state}`,
  exchangeCode: async () => FAKE_TOKENS,
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-gmail-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
    MAILBOX_QUIET_DAYS: "7",
  })
  gmail = new FakeGmail([fakeMessage("a"), fakeMessage("b"), fakeMessage("c")])
  deps = { config, apiFor: () => gmail, now: () => Date.UTC(2026, 11, 2) }
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

test("asks only for modify and send scopes", () => {
  expect(GMAIL_SCOPES).toEqual([
    "https://www.googleapis.com/auth/gmail.modify",
    "https://www.googleapis.com/auth/gmail.send",
  ])
})

test("connecting an account writes one token file with mode 600", async () => {
  const accountId = await connectAccount(deps, fakeOAuth, "code")
  const file = tokenFilePath(config.accountsDir, accountId)
  expect(statSync(file).mode & FILE_PERMISSION_BITS).toBe(TOKEN_FILE_MODE)
  expect(listAccountIds(config.accountsDir)).toEqual([accountId])
  expect(accountId).not.toContain(FAKE_ADDRESS)
  expect(JSON.parse(readFileSync(file, "utf8")).tokens).toEqual(FAKE_TOKENS)
})

test("callback rejects a state it did not issue", async () => {
  const states = createStateStore()
  const response = await finishConnect(
    new Request("http://localhost/api/accounts/callback?code=x&state=forged"),
    deps,
    fakeOAuth,
    states
  )
  expect(response.status).toBe(400)
  expect(listAccountIds(config.accountsDir)).toEqual([])
})

test("connect then callback with the issued state stores and syncs the account", async () => {
  const states = createStateStore()
  const start = startConnect(fakeOAuth, states)
  const state = new URL(start.headers.get("Location") ?? "").searchParams.get(
    "state"
  )
  const response = await finishConnect(
    new Request(`http://localhost/api/accounts/callback?code=x&state=${state}`),
    deps,
    fakeOAuth,
    states
  )
  expect(response.status).toBe(302)
  const [accountId] = listAccountIds(config.accountsDir)
  expect(recentMessages(config.dataDir, accountId, 0)).toHaveLength(3)
})

test("first sync pages through every message and keeps the headers", async () => {
  const accountId = await connectAccount(deps, fakeOAuth, "code")
  const result = await syncAccount(deps, accountId)
  expect(result).toEqual({ kind: "full", fetched: 3, deleted: 0 })
  const [first] = recentMessages(config.dataDir, accountId, 0)
  expect(first).toMatchObject({
    sender: expect.stringContaining("news@shop.example.test"),
    subject: expect.stringMatching(/^Subject /),
    labels: ["INBOX"],
    snippet: expect.stringMatching(/^snippet /),
    listUnsubscribe: expect.stringContaining("https://shop.example.test/u/"),
  })
})

test("second sync fetches only what history says changed", async () => {
  const accountId = await connectAccount(deps, fakeOAuth, "code")
  await syncAccount(deps, accountId)
  gmail.messages.set("d", fakeMessage("d"))
  gmail.messages.set("a", fakeMessage("a", { labelIds: ["TRASH"] }))
  gmail.messages.delete("b")
  gmail.history = [
    { historyId: "101", changedIds: ["d", "a"], deletedIds: ["b"] },
  ]
  gmail.calls = []
  const result = await syncAccount(deps, accountId)
  expect(result).toEqual({ kind: "incremental", fetched: 2, deleted: 1 })
  expect(gmail.calls).not.toContain("listMessageIds")
  const byId = new Map(
    recentMessages(config.dataDir, accountId, 0).map((m) => [m.id, m])
  )
  expect([...byId.keys()].sort()).toEqual(["a", "c", "d"])
  expect(byId.get("a")?.labels).toEqual(["TRASH"])
})

test("expired historyId falls back to a full sync", async () => {
  const accountId = await connectAccount(deps, fakeOAuth, "code")
  await syncAccount(deps, accountId)
  gmail.historyFailure = Object.assign(new Error("Not Found"), { status: 404 })
  const result = await syncAccount(deps, accountId)
  expect(result?.kind).toBe("full")
})

test("revoked token marks the account as needing login with a reason", async () => {
  const accountId = await connectAccount(deps, fakeOAuth, "code")
  gmail.failWith = Object.assign(new Error("invalid_grant"), {
    response: { status: 400, data: { error: "invalid_grant" } },
  })
  expect(await syncAccount(deps, accountId)).toBeUndefined()
  const [status] = accountStatuses(config)
  expect(status.state).toBe("needs_login")
  expect(status.reason).toContain("invalid_grant")
})

test("status is ok after fresh mail and quiet when nothing arrived for the configured days", async () => {
  const accountId = await connectAccount(deps, fakeOAuth, "code")
  await syncAccount(deps, accountId)
  const newest = Date.UTC(2026, 11, 1)
  expect(accountStatuses(config, newest + DAY_MS)[0].state).toBe("ok")
  const later = accountStatuses(config, newest + 8 * DAY_MS)[0]
  expect(later.state).toBe("quiet")
  expect(later.reason).toContain("7 days")
})

test("no account or data file is tracked by git", () => {
  const tracked = execFileSync("git", ["ls-files", "accounts", "data"], {
    encoding: "utf8",
  })
  expect(tracked.trim()).toBe("")
})
