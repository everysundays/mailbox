import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, expect, test } from "vitest"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { databasePath } from "@/gmail/database"
import { lowPrioritySenders } from "@/gmail/priority"
import { runRound, senderRulesStep } from "@/gmail/schedule"
import { hasReadableStore, senderRules, withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { createGmailSource } from "@/mail/gmail-source"
import { FakeGmail, fakeMessage } from "./fake-gmail"

const HOME = "home@example.com"
const WORK = "work@example.com"
const FRIEND = "friend@example.test"

let root: string
let config: GmailConfig
let boxes: Record<string, FakeGmail>

const personMail = (id: string, from: string) =>
  fakeMessage(id, {
    internalDate: String(Date.now()),
    headers: [
      { name: "From", value: from },
      { name: "Subject", value: `Subject ${id}` },
    ],
  })

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-actions-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  boxes = {
    [HOME]: new FakeGmail([personMail("a", `Friend <${FRIEND}>`), personMail("b", "Other <other@example.test>")]),
    [WORK]: new FakeGmail([personMail("c", `Friend at work <${FRIEND.toUpperCase()}>`)]),
  }
  Object.keys(boxes).forEach((emailAddress) =>
    saveAccountFile(config.accountsDir, {
      accountId: accountIdFor(emailAddress),
      emailAddress,
      tokens: { access_token: emailAddress },
    })
  )
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

const apiFor = (tokens: { access_token?: string | null }) => boxes[tokens.access_token ?? ""]
const source = () => createGmailSource(config, Date.now, apiFor)
const listed = async () => (await source().peopleMails()).map(({ id }) => id).sort()
const lowered = async () =>
  (await source().peopleMails()).filter(({ lowPriority }) => lowPriority).map(({ id }) => id).sort()
const labelsInGmail = (address: string, id: string) => boxes[address].messages.get(id)?.labelIds
const round = () =>
  runRound({ config, apiFor, log: () => {}, applyRules: senderRulesStep(() => "คน", () => {}) })

function inDatabase<T>(use: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(databasePath(config.dataDir))
  try {
    return use(db)
  } finally {
    db.close()
  }
}

test("a trashed mail goes to the Gmail trash, only that one, and undo puts it back in the Inbox", async () => {
  await round()
  await source().trashMail("a")
  expect(labelsInGmail(HOME, "a")).toEqual(["TRASH"])
  expect(labelsInGmail(HOME, "b")).toEqual(["INBOX"])
  expect(labelsInGmail(WORK, "c")).toEqual(["INBOX"])
  expect(await listed()).toEqual(["b", "c"])
  await source().restoreMail("a")
  expect(labelsInGmail(HOME, "a")).toEqual(["INBOX"])
  expect(await listed()).toEqual(["a", "b", "c"])
})

test("an archived mail leaves the Inbox but not Gmail, stays away after a round, and undo puts it back", async () => {
  await round()
  await source().archiveMail("a")
  expect(labelsInGmail(HOME, "a")).toEqual([])
  expect(labelsInGmail(HOME, "b")).toEqual(["INBOX"])
  expect(await listed()).toEqual(["b", "c"])
  boxes[HOME].history = [{ changedIds: ["a"], deletedIds: [], historyId: "101" }]
  await round()
  expect(await listed()).toEqual(["b", "c"])
  await source().restoreMail("a")
  expect(labelsInGmail(HOME, "a")).toEqual(["INBOX"])
  expect(await listed()).toEqual(["a", "b", "c"])
})

test("trash, archive and undo are in the command log of the account the mail is in", async () => {
  await round()
  await source().trashMail("c")
  await source().restoreMail("c")
  await source().archiveMail("c")
  const logged = inDatabase((db) =>
    db
      .prepare(
        `SELECT accounts.account_id AS account, command, count, result, ordered_by AS orderedBy
         FROM command_log JOIN accounts ON accounts.id = command_log.account ORDER BY command_log.id`
      )
      .all()
      .map((row) => ({ ...row }))
  )
  const entry = { account: accountIdFor(WORK), count: 1, result: "ok", orderedBy: "page" }
  expect(logged).toEqual([
    { ...entry, command: "trash" },
    { ...entry, command: "undo" },
    { ...entry, command: "archive" },
  ])
})

test("a mail Gmail does not move stays on the page, and an unknown mail is refused", async () => {
  await round()
  boxes[HOME].failWith = new Error("Gmail answered 503")
  await expect(source().trashMail("a")).rejects.toThrow(/moving message a/)
  await expect(source().archiveMail("a")).rejects.toThrow(/moving message a/)
  expect(await listed()).toEqual(["a", "b", "c"])
  await expect(source().trashMail("missing")).rejects.toThrow(/not in any connected account/)
  const results = inDatabase((db) => db.prepare("SELECT DISTINCT result FROM command_log").all().map((row) => row.result))
  expect(results).toEqual(["failed"])
})

test("a low priority holds for the sender in every account and for mail that comes later, and can be taken off", async () => {
  await round()
  expect(await lowered()).toEqual([])
  const [friend] = (await source().peopleMails()).filter(({ id }) => id === "a")
  await source().setLowPriority(friend.senderId, true)
  await source().setLowPriority(friend.senderId, true)
  expect(await lowered()).toEqual(["a", "c"])
  const later = personMail("d", `Friend <${FRIEND}>`)
  boxes[WORK].messages.set("d", later)
  boxes[WORK].history = [{ changedIds: ["d"], deletedIds: [], historyId: "101" }]
  await round()
  expect(await lowered()).toEqual(["a", "c", "d"])
  await source().setLowPriority(friend.senderId, false)
  expect(await lowered()).toEqual([])
  expect(await listed()).toEqual(["a", "b", "c", "d"])
})

test("a low priority makes no sender rule and moves no mail in Gmail", async () => {
  await round()
  const rules = () => [...senderRules(config.dataDir)]
  const before = rules()
  boxes[HOME].calls = []
  await source().setLowPriority(FRIEND, true)
  await round()
  expect(rules()).toEqual(before)
  expect(boxes[HOME].calls.filter((call) => /trash|Inbox|send/i.test(call))).toEqual([])
})

test("a database of the version before gets the new table and keeps its mail", async () => {
  await round()
  inDatabase((db) => db.exec("DROP TABLE low_priority_senders; PRAGMA user_version = 2"))
  expect(hasReadableStore(config.dataDir, accountIdFor(HOME))).toBe(true)
  expect(lowPrioritySenders(config.dataDir)).toEqual(new Set())
  await source().setLowPriority(FRIEND, true)
  expect(await lowered()).toEqual(["a", "c"])
  expect(await listed()).toEqual(["a", "b", "c"])
})

test("low priorities are still there after the version before has opened the database and marked it as its own", async () => {
  await round()
  await source().setLowPriority(FRIEND, true)
  inDatabase((db) => db.exec("PRAGMA user_version = 2"))
  withStore(config.dataDir, accountIdFor(HOME), (store) => store.messagesSince(0))
  expect(await lowered()).toEqual(["a", "c"])
})
