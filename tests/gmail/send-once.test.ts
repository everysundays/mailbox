import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { AccountDeps } from "@/gmail/accounts"
import { connectAccount, syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { withStore } from "@/gmail/store"
import { createGmailSource } from "@/mail/gmail-source"
import { FakeGmail, fakeMessage } from "./fake-gmail"

const NOW = Date.UTC(2026, 11, 2)
const THREAD = "thread-lunch"
const TEXT = "ได้ครับ\n\nพรุ่งนี้  เจอกัน"

let root: string
let config: GmailConfig
let gmail: FakeGmail
let deps: AccountDeps
let accountId: string

function put(id: string, from: string, labelIds = ["INBOX"], inReplyTo = "") {
  gmail.messages.set(
    id,
    fakeMessage(id, {
      threadId: THREAD,
      labelIds,
      internalDate: String(NOW - 1000 * (10 - gmail.messages.size)),
      headers: [
        { name: "From", value: from },
        { name: "Message-ID", value: `<${id}@example.test>` },
        { name: "In-Reply-To", value: inReplyTo },
      ],
    })
  )
}

beforeEach(async () => {
  root = mkdtempSync(path.join(os.tmpdir(), "mailbox-send-once-"))
  config = readGmailConfig({
    MAILBOX_ACCOUNTS_DIR: path.join(root, "accounts"),
    MAILBOX_DATA_DIR: path.join(root, "data"),
  })
  gmail = new FakeGmail()
  deps = { config, apiFor: () => gmail, now: () => NOW }
  put("ann", "ann@example.test")
  put("bob", "bob@example.test")
  accountId = await connectAccount(
    deps,
    { authUrl: () => "https://accounts.example.test/auth", exchangeCode: async () => ({ access_token: "fake" }) },
    "code"
  )
  await syncAccount(deps, accountId)
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

const page = () => createGmailSource(config, () => NOW, deps.apiFor)
const shown = async () => (await page().peopleMails()).map(({ id }) => id).sort()
const attempts = () => withStore(config.dataDir, accountId, (store) => [...store.metaByPrefix("sending:").keys()])
const log = () => withStore(config.dataDir, accountId, (store) => store.commandLog())

function loseTheNextAnswer({ accepted }: { accepted: boolean }) {
  const send = gmail.sendMessage.bind(gmail)
  gmail.sendMessage = async (raw, threadId) => {
    gmail.sendMessage = send
    if (accepted) await send(raw, threadId)
    throw new Error("socket hang up")
  }
}

test("a reply Gmail took before the line was cut is not sent again, and its mail leaves the page", async () => {
  loseTheNextAnswer({ accepted: true })
  await expect(page().sendReply("ann", TEXT)).rejects.toThrow("failed")
  expect(await page().sendReply("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(1)
  expect(await shown()).toEqual(["bob"])
  expect(attempts()).toEqual([])
  expect(log()).toMatchObject([
    { command: "reply", count: 0, result: "failed" },
    { command: "reply", count: 1, result: "ok" },
  ])
})

test("a reply Gmail did not take is sent once by the next press", async () => {
  loseTheNextAnswer({ accepted: false })
  await expect(page().sendReply("ann", TEXT)).rejects.toThrow("failed")
  expect(gmail.sent).toHaveLength(0)
  expect(await page().sendReply("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(1)
  expect(await shown()).toEqual(["bob"])
  expect(attempts()).toEqual([])
})

test("a reply that reached the app but not the phone is not sent again", async () => {
  await page().sendReply("ann", TEXT)
  expect(await page().sendReply("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(1)
  expect(log()).toHaveLength(1)
})

test("a changed text after a reply that did go is not sent, and the page is told so", async () => {
  loseTheNextAnswer({ accepted: true })
  await expect(page().sendReply("ann", TEXT)).rejects.toThrow("failed")
  expect(await page().sendReply("ann", "ไม่ได้ครับ")).toBe("other-text-sent-before")
  expect(gmail.sent).toHaveLength(1)
})

test("a second press while the first is still under way waits for it and sends nothing", async () => {
  const send = gmail.sendMessage.bind(gmail)
  gmail.sendMessage = async (raw, threadId) => {
    await new Promise((resolve) => setTimeout(resolve, 20))
    return send(raw, threadId)
  }
  expect(await Promise.all([page().sendReply("ann", TEXT), page().sendReply("ann", TEXT)])).toEqual(["sent", "sent"])
  expect(gmail.sent).toHaveLength(1)
})

test("a reply that was lost is still sent when only another person of the thread was answered since", async () => {
  loseTheNextAnswer({ accepted: false })
  await expect(page().sendReply("ann", TEXT)).rejects.toThrow("failed")
  await page().sendReply("bob", TEXT)
  expect(await page().sendReply("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(2)
})

test("a reply written in Gmail before the first press does not count as the lost one", async () => {
  put("from-gmail", "someone@example.test", ["SENT"], "<ann@example.test>")
  loseTheNextAnswer({ accepted: false })
  await expect(page().sendReply("ann", TEXT)).rejects.toThrow("failed")
  expect(await page().sendReply("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(1)
})

test("a reply Gmail took on the second of two failed presses is still found", async () => {
  loseTheNextAnswer({ accepted: false })
  await expect(page().sendReply("ann", TEXT)).rejects.toThrow("failed")
  loseTheNextAnswer({ accepted: true })
  await expect(page().sendReply("ann", TEXT)).rejects.toThrow("failed")
  expect(await page().sendReply("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(1)
})

test("when Gmail cannot say whether the reply went, nothing is sent and the mail stays", async () => {
  loseTheNextAnswer({ accepted: true })
  await expect(page().sendReply("ann", TEXT)).rejects.toThrow("failed")
  vi.spyOn(gmail, "sentInThread").mockRejectedValueOnce(new Error("no network"))
  await expect(page().sendReply("ann", TEXT)).rejects.toThrow("failed")
  expect(gmail.sent).toHaveLength(1)
  expect(await shown()).toEqual(["ann", "bob"])
  expect(await page().sendReply("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(1)
})
