import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { databasePath } from "@/gmail/database"
import { runRound, senderRulesStep } from "@/gmail/schedule"
import { withStore } from "@/gmail/store"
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

function inDatabase<T>(use: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(databasePath(config.dataDir))
  try {
    return use(db)
  } finally {
    db.close()
  }
}

function writeAsVersionOne(db: DatabaseSync, account: number, senderId: string, rule: string) {
  db.prepare(
    `INSERT INTO sender_rules (account, sender_id, rule) VALUES (?, ?, ?)
     ON CONFLICT(account, sender_id) DO UPDATE SET rule = excluded.rule`
  ).run(account, senderId, rule)
}

function goBackToVersionOne() {
  inDatabase((db) => {
    db.exec("DROP TABLE shared_rules; PRAGMA user_version = 1")
    ;[["drop", 1], ["keep", 2]].forEach(([rule, account]) => writeAsVersionOne(db, Number(account), NEWS, String(rule)))
  })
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

test("old files' rules become one set, and where accounts differ the one that deletes least wins", () => {
  const [home, work] = [HOME, WORK].map(accountIdFor)
  writeLegacyFile(config.dataDir, home, "drop")
  writeLegacyFile(config.dataDir, work, "keep")
  const all = {
    [SHARED_SENDER]: "keep",
    [`only-${home}@example.test`]: "look",
    [`only-${work}@example.test`]: "look",
  }
  expect([home, work].map(rulesOf)).toEqual([all, all])
})

test("rules kept per account in the one database become one set the same way", () => {
  const [home, work] = [HOME, WORK].map(connect)
  ;[home, work].forEach(rulesOf)
  goBackToVersionOne()
  expect([home, work].map(rulesOf)).toEqual([{ [NEWS]: "keep" }, { [NEWS]: "keep" }])
})

test("the version before this one finds no outdated rule, and what it saves joins the set at the next release", async () => {
  const home = connect(HOME)
  await source().saveSenderRules([{ senderId: NEWS, rule: "drop" }])
  rulesOf(home)
  inDatabase((db) => {
    expect(db.prepare("SELECT * FROM sender_rules").all()).toEqual([])
    writeAsVersionOne(db, 1, NEWS, "keep")
    writeAsVersionOne(db, 1, "else@example.test", "drop")
  })
  expect(rulesOf(home)).toEqual({ [NEWS]: "keep", "else@example.test": "drop" })
  await source().saveSenderRules([{ senderId: NEWS, rule: "drop" }])
  expect(rulesOf(home)).toEqual({ [NEWS]: "drop", "else@example.test": "drop" })
})

test("an old file that becomes readable later brings back no always-delete rule", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const home = connect(HOME)
  const work = connect(WORK)
  mkdirSync(config.dataDir, { recursive: true })
  writeFileSync(legacyPath(config.dataDir, work), "not a database ".repeat(100))
  await source().undoTrash(await source().trashSender(NEWS))
  rmSync(legacyPath(config.dataDir, work))
  writeLegacyFile(config.dataDir, work, "drop")
  rulesOf(work)
  expect(rulesOf(home)).toEqual({ [`only-${work}@example.test`]: "look" })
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
