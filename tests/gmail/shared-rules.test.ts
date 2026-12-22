import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { databasePath } from "@/gmail/database"
import { runRound, senderRulesStep } from "@/gmail/schedule"
import { hasStore, withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { createGmailSource } from "@/mail/gmail-source"
import { FakeGmail, fakeMessage } from "./fake-gmail"
import { SHARED_SENDER, legacyPath, writeLegacyFile } from "./legacy-files"

const HOME = "home@example.com"
const WORK = "work@example.com"
const NEWS = "news@shop.example.test"
const ADVERT_KIND = "โฆษณา"

let root: string
let config: GmailConfig

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-shared-rules-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

function connect(emailAddress: string) {
  const accountId = accountIdFor(emailAddress)
  saveAccountFile(config.accountsDir, { accountId, emailAddress, tokens: { access_token: "fake-access" } })
  return accountId
}

function source() {
  return createGmailSource(config, Date.now, () => new FakeGmail([]))
}

function rulesOf(accountId: string) {
  return withStore(config.dataDir, accountId, (store) => Object.fromEntries(store.senderRules()))
}

function newsMail(id: string, sender = NEWS) {
  return fakeMessage(id, {
    internalDate: String(Date.now()),
    headers: [
      { name: "From", value: `News <${sender}>` },
      { name: "List-Unsubscribe", value: "<https://shop.example.test/u>" },
    ],
  })
}

async function roundWith(gmail: FakeGmail) {
  await runRound({
    config,
    apiFor: () => gmail,
    log: () => {},
    applyRules: senderRulesStep(() => ADVERT_KIND, () => {}),
  })
}

function goBackToVersionOne() {
  const db = new DatabaseSync(databasePath(config.dataDir))
  db.exec("DROP TABLE shared_rules; PRAGMA user_version = 1")
  db.close()
}

test("a rule set before an account is added is used on that account's mail in its first round", async () => {
  connect(HOME)
  await source().saveSenderRules([{ senderId: NEWS, rule: "drop" }])
  await source().removeAccount(accountIdFor(HOME))
  const work = connect(WORK)
  const gmail = new FakeGmail([newsMail("a"), newsMail("b", "else@example.test")])
  await roundWith(gmail)
  expect(gmail.calls.filter((call) => call === "trashMessage")).toHaveLength(1)
  expect(withStore(config.dataDir, work, (store) => store.messageById("a")?.labels)).toContain("TRASH")
  expect(withStore(config.dataDir, work, (store) => store.messageById("b")?.labels)).not.toContain("TRASH")
  expect((await source().newSenders()).map(({ id }) => id)).toEqual(["else@example.test"])
})

test("a keep rule set before an account is added holds for its mail and does not ask again", async () => {
  connect(HOME)
  await source().saveSenderRules([{ senderId: NEWS, rule: "keep" }])
  connect(WORK)
  const gmail = new FakeGmail([newsMail("a")])
  await roundWith(gmail)
  expect(gmail.calls).not.toContain("trashMessage")
  expect(await source().newSenders()).toEqual([])
  expect((await source().autoHandled()).kept).toBeGreaterThan(0)
})

test("rules stay when an account is removed, also the last one", async () => {
  const [home, work] = [HOME, WORK].map(connect)
  await source().saveSenderRules([{ senderId: NEWS, rule: "drop" }])
  await source().removeAccount(home)
  expect(rulesOf(work)).toEqual({ [NEWS]: "drop" })
  await source().removeAccount(work)
  connect(HOME)
  expect(rulesOf(home)).toEqual({ [NEWS]: "drop" })
})

test("undoing a trash takes the rule away for every account", async () => {
  const [home, work] = [HOME, WORK].map(connect)
  const batch = await source().trashSender(NEWS)
  expect(rulesOf(work)).toEqual({ [NEWS]: "drop" })
  await source().undoTrash(batch)
  expect([home, work].map(rulesOf)).toEqual([{}, {}])
})

test("rules kept per account become one set, and where accounts differ the one that deletes least wins", () => {
  const [home, work] = [HOME, WORK].map(accountIdFor)
  writeLegacyFile(config.dataDir, home, "drop")
  writeLegacyFile(config.dataDir, work, "keep")
  expect(hasStore(config.dataDir, home)).toBe(true)
  goBackToVersionOne()
  const all = {
    [SHARED_SENDER]: "keep",
    [`only-${home}@example.test`]: "look",
    [`only-${work}@example.test`]: "look",
  }
  expect([home, work].map(rulesOf)).toEqual([all, all])
})

test("the version before this one can still read and write its own rules after a release is put back", () => {
  const home = accountIdFor(HOME)
  writeLegacyFile(config.dataDir, home, "drop")
  expect(hasStore(config.dataDir, home)).toBe(true)
  const db = new DatabaseSync(databasePath(config.dataDir))
  const read = db.prepare("SELECT sender_id, rule FROM sender_rules WHERE account = 1").all()
  db.prepare(
    `INSERT INTO sender_rules (account, sender_id, rule) VALUES (1, ?, 'keep')
     ON CONFLICT(account, sender_id) DO UPDATE SET rule = excluded.rule`
  ).run(SHARED_SENDER)
  db.close()
  expect(read).toHaveLength(2)
})

test("rules of an old file that becomes readable later join the set and change no rule already in it", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const home = connect(HOME)
  const work = connect(WORK)
  writeLegacyFile(config.dataDir, home, "keep")
  writeFileSync(legacyPath(config.dataDir, work), "not a database ".repeat(100))
  await source().saveSenderRules([{ senderId: NEWS, rule: "look" }])
  rmSync(legacyPath(config.dataDir, work))
  writeLegacyFile(config.dataDir, work, "drop")
  expect(rulesOf(work)).toEqual({
    [SHARED_SENDER]: "look",
    [`only-${home}@example.test`]: "look",
    [`only-${work}@example.test`]: "look",
  })
})
