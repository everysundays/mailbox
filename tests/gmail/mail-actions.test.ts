import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { databasePath } from "@/gmail/database"
import { lowPrioritySenders } from "@/gmail/priority"
import { runRound, senderRulesStep } from "@/gmail/schedule"
import { hasReadableStore, saveSenderRules, senderRules, withStore } from "@/gmail/store"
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

const NEWS = "news@letters.example.test"
const SIGNED_OUT = Object.assign(new Error("Request had invalid authentication credentials"), { status: 401 })

function fillWithNews() {
  boxes[HOME] = new FakeGmail(Array.from({ length: 6 }, (_, i) => personMail(`home-${i}`, `News <${NEWS}>`)))
  boxes[WORK] = new FakeGmail(Array.from({ length: 2 }, (_, i) => personMail(`work-${i}`, `News <${NEWS}>`)))
}

const inTrash = (address: string) =>
  [...boxes[address].messages.values()].filter(({ labelIds }) => labelIds.includes("TRASH")).length

const commandsOf = (address: string) =>
  withStore(config.dataDir, accountIdFor(address), (store) => store.commandLog()).map(({ command, count, result }) => [command, count, result])

const dropNews = () =>
  runRound({ config, apiFor, log: () => {}, applyRules: senderRulesStep(() => "โฆษณา", () => {}) })

test("mail moved by the page and two rule steps at the same time has one line each in the command log", async () => {
  fillWithNews()
  await round()
  saveSenderRules(config.dataDir, [[NEWS, "drop"]])
  const step = () => senderRulesStep(() => "โฆษณา", () => {})({ config, apiFor }, accountIdFor(HOME))
  const counts = await Promise.all([step(), step(), step()])
  expect(inTrash(HOME)).toBe(6)
  expect(commandsOf(HOME)).toEqual(Array(6).fill(["rule-trash", 1, "ok"]))
  expect(counts.reduce((sum, { trashed }) => sum + trashed, 0)).toBe(6)
})

test("a mail trashed twice at once from the page and by the rule is logged once, and again only after an undo", async () => {
  fillWithNews()
  await round()
  saveSenderRules(config.dataDir, [[NEWS, "drop"]])
  await Promise.all([source().trashMail("work-0"), source().trashMail("work-0"), dropNews()])
  expect(inTrash(WORK)).toBe(2)
  expect(commandsOf(WORK).reduce((sum, [, count]) => sum + Number(count), 0)).toBe(2)
  await source().restoreMail("work-0")
  await source().trashMail("work-0")
  expect(commandsOf(WORK).slice(-2)).toEqual([
    ["undo", 1, "ok"],
    ["trash", 1, "ok"],
  ])
})

test("a move is logged also when a fetch saw it in the trash first", async () => {
  await round()
  const gmail = boxes[HOME]
  const trashMessage = gmail.trashMessage.bind(gmail)
  gmail.trashMessage = async (id) => {
    await trashMessage(id)
    withStore(config.dataDir, accountIdFor(HOME), (store) => {
      const message = store.messageById(id)
      if (message) store.upsertMessage({ ...message, labels: ["TRASH"] })
    })
  }
  await source().trashMail("a")
  expect(commandsOf(HOME)).toEqual([["trash", 1, "ok"]])
})

test("a rule stops an account whose login is lost at its first mail, and the next account goes on", async () => {
  fillWithNews()
  await round()
  saveSenderRules(config.dataDir, [[NEWS, "drop"]])
  let tries = 0
  boxes[HOME].trashMessage = async () => {
    tries += 1
    throw SIGNED_OUT
  }
  await dropNews()
  expect(tries).toBe(1)
  expect(commandsOf(HOME)).toEqual([["rule-trash", 0, "failed"]])
  expect(inTrash(WORK)).toBe(2)
})

test("clearing a sender on the page passes over an account whose login is lost and reports it", async () => {
  fillWithNews()
  ;[HOME, WORK].forEach((address) =>
    boxes[address].messages.forEach((mail, id) => boxes[address].messages.set(id, { ...mail, labelIds: [] }))
  )
  await round()
  const lost = [HOME, WORK].sort((a, b) => accountIdFor(a).localeCompare(accountIdFor(b)))[0]
  const other = lost === HOME ? WORK : HOME
  let tries = 0
  boxes[lost].trashMessage = async () => {
    tries += 1
    throw SIGNED_OUT
  }
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {})
  const batch = await createGmailSource(config, Date.now, apiFor, () => "โฆษณา").trashSender(NEWS)
  quiet.mockRestore()
  expect(tries).toBe(1)
  expect(inTrash(other)).toBe(boxes[other].messages.size)
  expect(batch.ids).toHaveLength(boxes[other].messages.size)
  expect(batch.failure).toMatch(/failed after 0 moved/)
})

test("a move ordered again after it is done is not counted again, for trash, archive and undo", async () => {
  await round()
  for (const order of ["archiveMail", "restoreMail", "trashMail", "restoreMail"] as const) {
    await source()[order]("a")
    await source()[order]("a")
  }
  expect(commandsOf(HOME)).toEqual([
    ["archive", 1, "ok"],
    ["undo", 1, "ok"],
    ["trash", 1, "ok"],
    ["undo", 1, "ok"],
  ])
})

test("a mail the rule has trashed and the page still shows is not counted by the page", async () => {
  fillWithNews()
  await round()
  saveSenderRules(config.dataDir, [[NEWS, "drop"]])
  await dropNews()
  await source().trashMail("work-0")
  expect(commandsOf(WORK)).toEqual([
    ["rule-trash", 1, "ok"],
    ["rule-trash", 1, "ok"],
  ])
})

test("a trash whose answer comes after an undo and another trash is counted too", async () => {
  await round()
  const gmail = boxes[HOME]
  const trashMessage = gmail.trashMessage.bind(gmail)
  let answer = () => {}
  gmail.trashMessage = async (id) => {
    await trashMessage(id)
    gmail.trashMessage = trashMessage
    await new Promise<void>((resolve) => (answer = resolve))
  }
  const late = source().trashMail("a")
  await source().restoreMail("a")
  await source().trashMail("a")
  answer()
  await late
  expect(commandsOf(HOME).map(([command]) => command)).toEqual(["undo", "trash", "trash"])
})

test("trash orders that start at different moments count each mail once", async () => {
  boxes[HOME] = new FakeGmail(Array.from({ length: 12 }, (_, i) => personMail(`home-${i}`, `News <${NEWS}>`)))
  await round()
  saveSenderRules(config.dataDir, [[NEWS, "drop"]])
  const gmail = boxes[HOME]
  const trashMessage = gmail.trashMessage.bind(gmail)
  let calls = 0
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  gmail.trashMessage = async (id) => {
    calls += 1
    await pause((calls * 7) % 11)
    await trashMessage(id)
    await pause((calls * 5) % 7)
  }
  const onPage = async (delay: number) => {
    await pause(delay)
    for (let i = 0; i < 12; i += 1) await source().trashMail(`home-${i}`)
  }
  await Promise.all([onPage(0), onPage(9), onPage(23), dropNews()])
  expect(commandsOf(HOME).reduce((sum, [, count]) => sum + Number(count), 0)).toBe(12)
})

test("a lost login is seen through the errors around it", async () => {
  fillWithNews()
  await round()
  saveSenderRules(config.dataDir, [[NEWS, "drop"]])
  let tries = 0
  boxes[HOME].trashMessage = async () => {
    tries += 1
    throw new Error("moving", { cause: new Error("refreshing", { cause: new Error("invalid_grant") }) })
  }
  await dropNews()
  expect(tries).toBe(1)
})

test("an error that is its own cause does not stop the page", async () => {
  await round()
  const endless = new Error("Gmail answered 503")
  endless.cause = endless
  boxes[HOME].trashMessage = async () => {
    throw endless
  }
  await expect(source().trashMail("a")).rejects.toThrow(/moving message a/)
  expect(commandsOf(HOME)).toEqual([["trash", 0, "failed"]])
})
