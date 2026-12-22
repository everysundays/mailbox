import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { createAiGmailSource } from "@/ai/gmail"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import type { MailSource } from "@/mail/source"
import { legacyPath, writeLegacyFile } from "./legacy-files"

const HOME = accountIdFor("home@example.com")
const WORK = accountIdFor("work@example.com")

let root: string
let config: GmailConfig
let source: MailSource

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-unreadable-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  mkdirSync(config.dataDir, { recursive: true })
  ;["home@example.com", "work@example.com"].forEach((emailAddress) =>
    saveAccountFile(config.accountsDir, {
      accountId: accountIdFor(emailAddress),
      emailAddress,
      tokens: { access_token: "fake-access" },
    })
  )
  writeLegacyFile(config.dataDir, HOME)
  writeFileSync(legacyPath(config.dataDir, WORK), "not a database ".repeat(100))
  source = createAiGmailSource(config)
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

test("the page shows the other accounts' mail when the old file of one cannot be read", async () => {
  await expect(source.newSenders()).resolves.toBeDefined()
  await expect(source.financeSummary()).resolves.toBeDefined()
  await expect(source.peopleMails()).resolves.toBeDefined()
  await expect(source.archiveSenders()).resolves.toBeDefined()
  const accounts = await source.accounts()
  expect(accounts.map(({ id }) => id).sort()).toEqual([HOME, WORK].sort())
  expect(accounts.find(({ id }) => id === WORK)?.reason).toBe("Its stored mail cannot be read")
})

test("a rule chosen on the page is saved for the accounts that can be read", async () => {
  await source.saveSenderRules([{ senderId: "news@example.com", rule: "drop" }])
  const rule = withStore(config.dataDir, HOME, (store) => store.senderRules().get("news@example.com"))
  expect(rule).toBe("drop")
})

test("the account whose old file cannot be read can be removed from the page and connected again", async () => {
  await source.accounts()
  await source.removeAccount(WORK)
  expect((await source.accounts()).map(({ id }) => id)).toEqual([HOME])
  saveAccountFile(config.accountsDir, {
    accountId: WORK,
    emailAddress: "work@example.com",
    tokens: { access_token: "fake-access" },
  })
  const again = (await source.accounts()).find(({ id }) => id === WORK)
  expect(again?.reason).toBe("Not synced yet")
})
