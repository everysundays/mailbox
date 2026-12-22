import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { senderRulesStep } from "@/gmail/schedule"
import { AccountStore, hasStore, withStore } from "@/gmail/store"
import { accountIdFor, listAccountIds, saveAccountFile, tokenFilePath } from "@/gmail/tokens"
import { createGmailSource } from "@/mail/gmail-source"
import { validateAccountId } from "@/mail/gmail-remote"
import { FakeGmail, fakeMessage } from "./fake-gmail"
import { countRows, legacyBytes, movedRows, writeLegacyFile, writeLegacyFileOfKilledProcess } from "./legacy-files"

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

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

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

function kept(accountId: string) {
  return [existsSync(tokenFilePath(config.accountsDir, accountId)), hasStore(config.dataDir, accountId)]
}

function secretMail(subject: string) {
  return {
    id: "m",
    threadId: "t",
    sender: "shop@example.com",
    subject,
    labels: ["INBOX"],
    snippet: "",
    listUnsubscribe: "",
    listUnsubscribePost: "",
    date: NOW,
  }
}

test("removing an account deletes only its token file and its rows and calls no Gmail", async () => {
  const [home, work] = [HOME, WORK].map(accountIdFor)
  writeLegacyFile(config.dataDir, home)
  writeLegacyFile(config.dataDir, work)
  connected(HOME)
  connected(WORK)
  ;[home, work].forEach((accountId) =>
    withStore(config.dataDir, accountId, (store) => store.startFullFetch(store.historyId(), "5", ["left"]))
  )
  const before = movedRows(config.dataDir, work)
  await source().removeAccount(home)
  expect(kept(home)).toEqual([false, false])
  expect(kept(work)).toEqual([true, true])
  expect(movedRows(config.dataDir, work)).toEqual(before)
  expect(countRows(config.dataDir)).toEqual({
    accounts: 1,
    fetch_queue: 21,
    messages: 20,
    meta: 27,
    sender_rules: 2,
    unsubscribes: 2,
    command_log: 3,
  })
  expect(listAccountIds(config.accountsDir)).toEqual([work])
  expect((await source().accounts()).map((a) => a.address)).toEqual([WORK])
  expect(gmailCalls).toBe(0)
})

test("removing an account deletes its own old file, so its mail and rule cannot come back, and no other old file", async () => {
  const [home, work] = [HOME, WORK].map(accountIdFor)
  writeLegacyFileOfKilledProcess(config.dataDir, home)
  writeLegacyFile(config.dataDir, work)
  const { [`${home}.sqlite`]: _, [`${home}.sqlite-wal`]: wal, ...others } = legacyBytes(config.dataDir)
  expect(wal).toBeDefined()
  connected(HOME)
  connected(WORK)
  await source().removeAccount(home)
  expect(readdirSync(config.dataDir).filter((name) => name.startsWith(home))).toEqual([])
  expect(legacyBytes(config.dataDir)).toEqual(others)
  readdirSync(config.dataDir)
    .filter((name) => name.startsWith("mailbox.sqlite"))
    .forEach((name) => rmSync(path.join(config.dataDir, name)))
  connected(HOME)
  withStore(config.dataDir, home, (store) => {
    expect(store.messagesSince(0)).toEqual([])
    expect(store.senderRules().size).toBe(0)
  })
})

test("an account whose old file cannot be read can be removed and added again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const home = accountIdFor(HOME)
  mkdirSync(config.dataDir, { recursive: true })
  writeFileSync(path.join(config.dataDir, `${home}.sqlite`), "not a database ".repeat(100))
  expect(() => connected(HOME)).toThrow(/Cannot move/)
  await source().removeAccount(home)
  connected(HOME)
  expect(kept(home)).toEqual([true, true])
})

test("removing an account while the worker has the database open leaves none of its mail in it", async () => {
  const home = connected(HOME)
  const work = connected(WORK)
  const worker = new AccountStore(config.dataDir, home)
  worker.upsertMessage(secretMail("home secret"))
  withStore(config.dataDir, work, (store) => store.upsertMessage(secretMail("work secret")))
  const onDisk = () =>
    readdirSync(config.dataDir)
      .map((name) => readFileSync(path.join(config.dataDir, name), "latin1"))
      .join("")
  expect(onDisk()).toContain("home secret")
  await source().removeAccount(home)
  expect(onDisk()).not.toContain("home secret")
  expect(onDisk()).toContain("work secret")
  worker.close()
})

test("a worker that still holds a removed account can write nothing, not even after it is added again", async () => {
  const home = connected(HOME)
  const worker = new AccountStore(config.dataDir, home)
  await source().removeAccount(home)
  expect(() => worker.upsertMessage(secretMail("late"))).toThrow(/was removed/)
  expect(hasStore(config.dataDir, home)).toBe(false)
  connected(HOME)
  expect(() => worker.setHistoryId("7")).toThrow(/was removed/)
  expect(() => worker.setSenderRule("shop@example.com", "drop")).toThrow(/was removed/)
  worker.close()
  expect(countRows(config.dataDir)).toMatchObject({ accounts: 1, messages: 0, meta: 0, sender_rules: 0 })
})

test("an account removed in the middle of its fetch stops the fetch and does not come back", async () => {
  const home = connected(HOME)
  const gmail = new FakeGmail(["a", "b", "c"].map((id) => fakeMessage(id)))
  const working = gmail.getMessage.bind(gmail)
  gmail.getMessage = async (id) => {
    if (id === "b") await source().removeAccount(home)
    return working(id)
  }
  await expect(syncAccount({ config, apiFor: () => gmail }, home)).rejects.toThrow(/Sync failed/)
  expect(gmail.calls.filter((call) => call === "getMessage")).toHaveLength(2)
  expect(countRows(config.dataDir)).toMatchObject({ accounts: 0, fetch_queue: 0, messages: 0, meta: 0 })
})

test("an account removed after its sync read the token and before it opened the database does not come back", async () => {
  const home = connected(HOME)
  const { dataDir } = config
  let removal: Promise<void> | undefined
  const racing = Object.defineProperty({ ...config }, "dataDir", {
    get: () => {
      removal ??= source().removeAccount(home)
      return dataDir
    },
  })
  const gmail = new FakeGmail([fakeMessage("a")])
  await expect(syncAccount({ config: racing, apiFor: () => gmail }, home)).rejects.toThrow(/was removed/)
  await removal
  expect(kept(home)).toEqual([false, false])
  expect(gmail.calls).toEqual([])
})

test("an account removed while its rule trash fails gets no command history back", async () => {
  const home = connected(HOME)
  const gmail = new FakeGmail([fakeMessage("a")])
  await syncAccount({ config, apiFor: () => gmail }, home)
  withStore(config.dataDir, home, (store) => store.setSenderRule("news@shop.example.test", "drop"))
  gmail.trashMessage = async () => {
    await source().removeAccount(home)
    throw new Error("connection lost")
  }
  const step = senderRulesStep(() => "โฆษณา", () => {})
  await expect(step({ config, apiFor: () => gmail }, home)).rejects.toThrow(/was removed/)
  expect(hasStore(config.dataDir, home)).toBe(false)
})

test("an account id that is not connected is refused and no file is deleted", async () => {
  const home = connected(HOME)
  const outside = path.join(root, "outside.json")
  writeFileSync(outside, "{}")
  for (const id of ["not-an-account", "../outside", accountIdFor("other@example.com")]) {
    await expect(source().removeAccount(id)).rejects.toThrow(/No connected account/)
  }
  expect(existsSync(outside)).toBe(true)
  expect(kept(home)).toEqual([true, true])
  expect(listAccountIds(config.accountsDir)).toEqual([home])
  expect(gmailCalls).toBe(0)
})

test("the remove server call needs a non-empty account id", () => {
  expect(validateAccountId("abc")).toBe("abc")
  expect(() => validateAccountId("")).toThrow()
  expect(() => validateAccountId(undefined)).toThrow()
  expect(() => validateAccountId({ id: "abc" })).toThrow()
})
