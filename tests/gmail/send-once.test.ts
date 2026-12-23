import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { BODY_MAX_CHARS } from "@/config"
import type { AccountDeps } from "@/gmail/accounts"
import { connectAccount, syncAccount } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { sendReply } from "@/gmail/reply"
import { withStore } from "@/gmail/store"
import { createGmailSource } from "@/mail/gmail-source"
import { FakeGmail, fakeMessage } from "./fake-gmail"

const NOW = Date.UTC(2026, 11, 2)
const THREAD = "thread-lunch"
const LONG_TEXT = "ก".repeat(BODY_MAX_CHARS)
const TEXT = "ได้ครับ\n\nพรุ่งนี้  เจอกัน"

let root: string
let config: GmailConfig
let gmail: FakeGmail
let deps: AccountDeps
let accountId: string

function put(id: string, from: string, labelIds = ["INBOX"], inReplyTo = "", messageId = `<${id}@example.test>`) {
  gmail.messages.set(
    id,
    fakeMessage(id, {
      threadId: THREAD,
      labelIds,
      internalDate: String(NOW - 1000 * (10 - gmail.messages.size)),
      headers: [
        { name: "From", value: from },
        { name: "Message-ID", value: messageId },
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
  deps = { config, apiFor: () => gmail, now: () => NOW, pause: async () => undefined }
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
const send = (mailId: string, body: string) => sendReply(deps, mailId, body)
const shown = async () => (await page().peopleMails()).map(({ id }) => id).sort()
const attempts = () => withStore(config.dataDir, accountId, (store) => [...store.metaByPrefix("sending:").keys()])
const log = () => withStore(config.dataDir, accountId, (store) => store.commandLog())

function loseTheNextAnswer({ accepted }: { accepted: boolean }) {
  const take = gmail.sendMessage.bind(gmail)
  gmail.sendMessage = async (raw, threadId) => {
    gmail.sendMessage = take
    if (accepted) await take(raw, threadId)
    throw new Error("socket hang up")
  }
}

test("a reply Gmail took before the line was cut is not sent again, and its mail leaves the page", async () => {
  loseTheNextAnswer({ accepted: true })
  await expect(send("ann", TEXT)).rejects.toThrow("failed")
  expect(await send("ann", TEXT)).toBe("sent")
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
  await expect(send("ann", TEXT)).rejects.toThrow("failed")
  expect(gmail.sent).toHaveLength(0)
  expect(await send("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(1)
  expect(await shown()).toEqual(["bob"])
  expect(attempts()).toEqual([])
})

test("a reply that reached the app but not the phone is not sent again", async () => {
  await send("ann", TEXT)
  expect(await send("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(1)
  expect(log()).toHaveLength(1)
})

test("a changed text after a reply that did go is not sent, and the page is told so", async () => {
  loseTheNextAnswer({ accepted: true })
  await expect(send("ann", TEXT)).rejects.toThrow("failed")
  expect(await send("ann", "ไม่ได้ครับ")).toBe("other-text-sent-before")
  expect(gmail.sent).toHaveLength(1)
})

test("a second press while the first is still under way waits for it and sends nothing", async () => {
  const take = gmail.sendMessage.bind(gmail)
  gmail.sendMessage = async (raw, threadId) => {
    await new Promise((resolve) => setTimeout(resolve, 20))
    return take(raw, threadId)
  }
  expect(await Promise.all([send("ann", TEXT), send("ann", TEXT)])).toEqual(["sent", "sent"])
  expect(gmail.sent).toHaveLength(1)
})

test("a reply that was lost is still sent when only another person of the thread was answered since", async () => {
  loseTheNextAnswer({ accepted: false })
  await expect(send("ann", TEXT)).rejects.toThrow("failed")
  await send("bob", TEXT)
  expect(await send("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(2)
})

test("a reply written in Gmail before the first press does not count as the lost one", async () => {
  put("from-gmail", "someone@example.test", ["SENT"], "<ann@example.test>")
  loseTheNextAnswer({ accepted: false })
  await expect(send("ann", TEXT)).rejects.toThrow("failed")
  expect(await send("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(1)
})

test("a reply Gmail took on the second of two failed presses is still found", async () => {
  loseTheNextAnswer({ accepted: false })
  await expect(send("ann", TEXT)).rejects.toThrow("failed")
  loseTheNextAnswer({ accepted: true })
  await expect(send("ann", TEXT)).rejects.toThrow("failed")
  expect(await send("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(1)
})

test("when Gmail cannot say whether the reply went, nothing is sent and the mail stays", async () => {
  loseTheNextAnswer({ accepted: true })
  await expect(send("ann", TEXT)).rejects.toThrow("failed")
  vi.spyOn(gmail, "sentInThread").mockRejectedValueOnce(new Error("no network"))
  await expect(send("ann", TEXT)).rejects.toThrow("failed")
  expect(gmail.sent).toHaveLength(1)
  expect(await shown()).toEqual(["ann", "bob"])
  expect(await send("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(1)
})

test("without a Message-ID, the reply to another person of the thread is not taken for the lost one", async () => {
  put("ann", "ann@example.test", ["INBOX"], "", "")
  put("bob", "bob@example.test", ["INBOX"], "", "")
  loseTheNextAnswer({ accepted: false })
  await expect(send("ann", TEXT)).rejects.toThrow("failed")
  loseTheNextAnswer({ accepted: true })
  await expect(send("bob", TEXT)).rejects.toThrow("failed")
  expect(await send("ann", TEXT)).toBe("sent")
  expect(await send("bob", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(2)
  expect(await shown()).toEqual([])
})

test("two mails of one person at the same moment each get their own reply", async () => {
  const twin = gmail.messages.get("ann")
  put("ann-2", "ann@example.test")
  gmail.messages.set("ann-2", { ...gmail.messages.get("ann-2")!, internalDate: twin!.internalDate })
  gmail.history = [{ historyId: "101", changedIds: ["ann-2"], deletedIds: [] }]
  await syncAccount(deps, accountId)
  await send("ann", TEXT)
  await send("ann-2", TEXT)
  expect(gmail.sent).toHaveLength(2)
})

test("a reply recorded before mail ids were kept still counts as sent", async () => {
  await send("ann", TEXT)
  withStore(config.dataDir, accountId, (store) => {
    const { mailId: _, ...old } = JSON.parse(store.metaByPrefix("reply:").get("sent-0") ?? "{}") as Record<string, unknown>
    store.writeMeta("reply:sent-0", JSON.stringify(old))
  })
  await send("ann", TEXT)
  expect(gmail.sent).toHaveLength(1)
})

test("a reply that Gmail shows in the thread a little late is found by the second look", async () => {
  loseTheNextAnswer({ accepted: true })
  await expect(send("ann", TEXT)).rejects.toThrow("failed")
  vi.spyOn(gmail, "sentInThread").mockResolvedValueOnce([])
  expect(await send("ann", TEXT)).toBe("sent")
  expect(gmail.sent).toHaveLength(1)
})

test("a long text that differs only at its end is told apart from the one that went", async () => {
  loseTheNextAnswer({ accepted: true })
  await expect(send("ann", `${LONG_TEXT} ได้`)).rejects.toThrow("failed")
  expect(await send("ann", `${LONG_TEXT} ไม่ได้`)).toBe("other-text-sent-before")
  expect(await send("ann", `${LONG_TEXT} ได้`)).toBe("sent")
  expect(gmail.sent).toHaveLength(1)
})
