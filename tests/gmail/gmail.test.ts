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
import { STATE_COOKIE, finishConnect, startConnect } from "@/gmail/routes"
import { causeChain } from "@/gmail/errors"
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
    new Request("http://localhost/mailbox/api/accounts/callback?code=x&state=forged"),
    deps,
    fakeOAuth,
    states
  )
  expect(response.status).toBe(400)
  expect(listAccountIds(config.accountsDir)).toEqual([])
})

function issuedState() {
  const states = createStateStore()
  const start = startConnect(fakeOAuth, states)
  const state =
    new URL(start.headers.get("Location") ?? "").searchParams.get("state") ?? ""
  return { states, state, setCookie: start.headers.get("Set-Cookie") ?? "" }
}

function callback(state: string, cookie: string) {
  return new Request(
    `http://localhost/mailbox/api/accounts/callback?code=x&state=${state}`,
    {
      headers: { Cookie: cookie },
    }
  )
}

test("connect binds the state to the browser with an httpOnly SameSite=Lax cookie", () => {
  const { state, setCookie } = issuedState()
  expect(setCookie).toContain(`${STATE_COOKIE}=${state}`)
  expect(setCookie).toContain("HttpOnly")
  expect(setCookie).toContain("SameSite=Lax")
})

test("the state cookie path covers the callback under the base path", () => {
  const { setCookie } = issuedState()
  const cookiePath = /Path=([^;]+)/.exec(setCookie)?.[1] ?? ""
  expect(cookiePath).toBe("/mailbox/api/accounts")
  expect(new URL(callback("x", "").url).pathname.startsWith(`${cookiePath}/`)).toBe(true)
})

test("callback rejects a valid state whose cookie belongs to another browser", async () => {
  const { states, state } = issuedState()
  const response = await finishConnect(
    callback(state, `${STATE_COOKIE}=someone-else`),
    deps,
    fakeOAuth,
    states
  )
  expect(response.status).toBe(400)
  expect(listAccountIds(config.accountsDir)).toEqual([])
})

test("callback rejects a state without its cookie", async () => {
  const { states, state } = issuedState()
  const response = await finishConnect(
    callback(state, ""),
    deps,
    fakeOAuth,
    states
  )
  expect(response.status).toBe(400)
})

test("connect then callback returns to settings before the first sync finishes, then syncs", async () => {
  const { states, state } = issuedState()
  const later: Array<Promise<unknown>> = []
  const response = await finishConnect(
    callback(state, `${STATE_COOKIE}=${state}`),
    deps,
    fakeOAuth,
    states,
    (task) => later.push(task)
  )
  expect(response.status).toBe(302)
  expect(response.headers.get("Location")).toBe("/mailbox/settings")
  expect(later).toHaveLength(1)
  const [accountId] = listAccountIds(config.accountsDir)
  expect(recentMessages(config.dataDir, accountId, 0)).toHaveLength(0)
  await Promise.all(later)
  expect(recentMessages(config.dataDir, accountId, 0)).toHaveLength(3)
})

test("error log carries every cause without addresses or tokens", () => {
  const original = new Error(
    `token ya29.secretvalue rejected for ${FAKE_ADDRESS}`
  )
  const chain = causeChain(
    new Error("Sync failed", {
      cause: new Error("Cannot fetch", { cause: original }),
    })
  )
  expect(chain).toContain("Sync failed")
  expect(chain).toContain("Cannot fetch")
  expect(chain).toContain("rejected")
  expect(chain).not.toContain(FAKE_ADDRESS)
  expect(chain).not.toContain("ya29.secretvalue")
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

test("the account server routes are tracked by git", () => {
  const tracked = execFileSync("git", ["ls-files", "src/routes/api/accounts"], {
    encoding: "utf8",
  })
  expect(tracked.trim().split("\n").sort()).toEqual([
    "src/routes/api/accounts/callback.ts",
    "src/routes/api/accounts/connect.ts",
  ])
})

test("no account or data file is tracked by git", () => {
  const tracked = execFileSync("git", ["ls-files", "accounts", "data"], {
    encoding: "utf8",
  })
  expect(tracked.trim()).toBe("")
})
