import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { AccountStore, databaseFiles, databasePath } from "@/gmail/store"
import { accountIdFor, listAccountIds, saveAccountFile, tokenFilePath } from "@/gmail/tokens"
import { createGmailSource } from "@/mail/gmail-source"
import { validateAccountId } from "@/mail/gmail-remote"

const NOW = Date.UTC(2026, 11, 18)
const HOME = "home@example.com"
const WORK = "work@example.com"

let root: string
let config: GmailConfig
let gmailCalls: number

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-remove-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  gmailCalls = 0
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function connected(emailAddress: string) {
  const accountId = accountIdFor(emailAddress)
  saveAccountFile(config.accountsDir, { accountId, emailAddress, tokens: { access_token: "fake-access" } })
  new AccountStore(config.dataDir, accountId).close()
  return accountId
}

function source() {
  return createGmailSource(config, () => NOW, () => {
    gmailCalls += 1
    throw new Error("no Gmail call is expected")
  })
}

function files(accountId: string) {
  return [tokenFilePath(config.accountsDir, accountId), databasePath(config.dataDir, accountId)]
}

test("removing an account deletes only its token file and database and calls no Gmail", async () => {
  const home = connected(HOME)
  const work = connected(WORK)
  await source().removeAccount(home)
  expect(files(home).map(existsSync)).toEqual([false, false])
  expect(files(work).map(existsSync)).toEqual([true, true])
  expect(listAccountIds(config.accountsDir)).toEqual([work])
  expect((await source().accounts()).map((a) => a.address)).toEqual([WORK])
  expect(gmailCalls).toBe(0)
})

test("removing an account while the worker has its database open leaves none of its mail on disk", async () => {
  const home = connected(HOME)
  const worker = new AccountStore(config.dataDir, home)
  worker.setSenderRule("shop@example.com", "keep")
  const stored = databaseFiles(config.dataDir, home)
  expect(stored.map(existsSync)).toEqual([true, true, true])
  await source().removeAccount(home)
  worker.close()
  expect(stored.map(existsSync)).toEqual([false, false, false])
})

test("an account id that is not connected is refused and no file is deleted", async () => {
  const home = connected(HOME)
  const outside = path.join(root, "outside.json")
  writeFileSync(outside, "{}")
  for (const id of ["not-an-account", "../outside", accountIdFor("other@example.com")]) {
    await expect(source().removeAccount(id)).rejects.toThrow(/No connected account/)
  }
  expect(existsSync(outside)).toBe(true)
  expect(files(home).map(existsSync)).toEqual([true, true])
  expect(listAccountIds(config.accountsDir)).toEqual([home])
  expect(gmailCalls).toBe(0)
})

test("the remove server call needs a non-empty account id", () => {
  expect(validateAccountId("abc")).toBe("abc")
  expect(() => validateAccountId("")).toThrow()
  expect(() => validateAccountId(undefined)).toThrow()
  expect(() => validateAccountId({ id: "abc" })).toThrow()
})
