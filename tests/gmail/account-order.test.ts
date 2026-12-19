import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import {
  accountIdFor,
  listAccountIds,
  saveAccountFile,
  tokenFilePath,
} from "@/gmail/tokens"

const MID = "mid@example.com"
const ZOE = "zoe@example.com"
const AMY = "amy@example.com"
const DAY = 24 * 60 * 60 * 1000
const FIRST = Date.UTC(2026, 0, 1)

let accountsDir: string

beforeEach(() => {
  accountsDir = path.join(
    mkdtempSync(path.join(os.tmpdir(), "mailbox-order-")),
    "accounts"
  )
})

afterEach(() =>
  rmSync(path.dirname(accountsDir), { recursive: true, force: true })
)

function add(emailAddress: string, now: number) {
  const accountId = accountIdFor(emailAddress)
  saveAccountFile(
    accountsDir,
    { accountId, emailAddress, tokens: { access_token: "fake-access" } },
    now
  )
  return accountId
}

function addLegacy(emailAddress: string, createdAt: number) {
  const accountId = accountIdFor(emailAddress)
  mkdirSync(accountsDir, { recursive: true })
  const file = tokenFilePath(accountsDir, accountId)
  writeFileSync(file, JSON.stringify({ accountId, emailAddress, tokens: {} }))
  utimesSync(file, new Date(createdAt), new Date(createdAt))
  return accountId
}

test("accounts are listed in the order they were added, not by their hash", () => {
  const added = [
    add(MID, FIRST),
    add(ZOE, FIRST + DAY),
    add(AMY, FIRST + 2 * DAY),
  ]
  expect([...added].sort()).not.toEqual(added)
  expect(listAccountIds(accountsDir)).toEqual(added)
})

test("a new account goes to the end of the list", () => {
  const mid = add(MID, FIRST)
  const zoe = add(ZOE, FIRST + DAY)
  const amy = add(AMY, FIRST + 2 * DAY)
  expect(listAccountIds(accountsDir).at(-1)).toBe(amy)
  expect(listAccountIds(accountsDir)).toEqual([mid, zoe, amy])
})

test("signing in again to an existing account keeps its position", () => {
  const mid = add(MID, FIRST)
  const zoe = add(ZOE, FIRST + DAY)
  const amy = add(AMY, FIRST + 2 * DAY)
  add(MID, FIRST + 3 * DAY)
  expect(listAccountIds(accountsDir)).toEqual([mid, zoe, amy])
})

test("accounts saved before the fix are ordered by when their token file was created", () => {
  const mid = addLegacy(MID, FIRST)
  const zoe = addLegacy(ZOE, FIRST + DAY)
  const amy = addLegacy(AMY, FIRST + 2 * DAY)
  expect(listAccountIds(accountsDir)).toEqual([mid, zoe, amy])
  add(MID, FIRST + 3 * DAY)
  const work = add("work@example.com", FIRST + 4 * DAY)
  expect(listAccountIds(accountsDir)).toEqual([mid, zoe, amy, work])
})
