import { execFile } from "node:child_process"
import path from "node:path"
import { promisify } from "node:util"
import { afterAll, beforeAll, expect, test, vi } from "vitest"
import { readInsights } from "@/ai/insights"
import { BASE_PATH } from "@/base-path"
import { saveSenderRules, withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "../gmail/fake-gmail"
import { getRaw, startServer } from "../web/served-files"
import { callApp } from "./app-call"
import { launchdEnv, makeAppFolder } from "./app-folder"
import { serveGmail } from "./gmail-server"

const run = promisify(execFile)
const MS_PER_MINUTE = 60_000
const HEARTBEAT_MAX_AGE_MS = 20 * MS_PER_MINUTE
const SHOP = "news@shop.example.test"
const FRIEND = "friend@example.test"
const PROMO = "promo@deals.example.test"
const PROMO_ALIKE = "promo@deals.example.test.other.test"
const CLOSE_TIMEOUT_MS = 10_000

const gmail = new FakeGmail()
const folder = makeAppFolder({
  GOOGLE_CLIENT_ID: "fake-id",
  GOOGLE_CLIENT_SECRET: "fake-secret",
  GOOGLE_REDIRECT_URI: "http://127.0.0.1/callback",
  MAILBOX_SOURCE: "gmail",
})
const dataDir = path.join(folder.root, "data")
const accountId = accountIdFor(FAKE_ADDRESS)

let fake: Awaited<ReturnType<typeof serveGmail>>
let web: Awaited<ReturnType<typeof startServer>> | undefined

function receive(id: string, from: string, kind: string, summary: string, labelIds = ["INBOX"]) {
  gmail.messages.set(
    id,
    fakeMessage(id, {
      labelIds,
      internalDate: String(Date.now() - MS_PER_MINUTE),
      headers: [
        { name: "From", value: `${id} <${from}>` },
        { name: "Subject", value: `Subject ${id}` },
      ],
    })
  )
  gmail.bodies.set(id, `kind-is-${kind} summary-is-${summary}`)
}

async function round() {
  const { stdout } = await run("npm", ["run", "sync:once"], {
    cwd: folder.root,
    env: launchdEnv(folder.home, fake.port),
  })
  return stdout
}

async function openApp() {
  web = await startServer(
    "npm",
    () => ["start"],
    { ...launchdEnv(folder.home, fake.port), HOST: "127.0.0.1" },
    folder.root
  )
}

async function closeApp() {
  const port = web?.port ?? 0
  web?.stop()
  web = undefined
  await vi.waitFor(() => expect(getRaw(port, `${BASE_PATH}/`)).rejects.toThrow("ECONNREFUSED"), CLOSE_TIMEOUT_MS)
}

async function mailPage() {
  const page = await getRaw(web?.port ?? 0, `${BASE_PATH}/`)
  expect(page.status).toBe(200)
  return page.body
}

beforeAll(async () => {
  fake = await serveGmail(gmail)
  saveAccountFile(path.join(folder.root, "accounts"), {
    accountId,
    emailAddress: FAKE_ADDRESS,
    tokens: { access_token: "fake-access" },
  })
  saveSenderRules(dataDir, [[SHOP, "drop"]])
})

afterAll(() => {
  web?.stop()
  fake.stop()
  folder.remove()
})

test("the worker reads its settings from the app folder and a round stores summary and heartbeat", async () => {
  receive("workshop", FRIEND, "คน", "ชวนคุยเวิร์กช็อป")
  receive("sale", SHOP, "โฆษณา", "ลดราคา")
  receive("receipt", SHOP, "ใบเสร็จ", "ใบเสร็จร้าน")
  receive("unreadable", SHOP, "ไม่รู้จัก", "อ่านไม่ออก")

  expect(await round()).toContain("round done")

  withStore(dataDir, accountId, (store) => {
    expect(readInsights(store).get("workshop")?.summary).toBe("ชวนคุยเวิร์กช็อป")
    expect(Date.now() - (store.heartbeatAt() ?? 0)).toBeLessThan(HEARTBEAT_MAX_AGE_MS)
  })
}, 60_000)

test("the round trashes only the advert of the always delete sender", () => {
  const trashed = [...gmail.messages.values()].filter((mail) => mail.labelIds.includes("TRASH"))
  expect(trashed.map((mail) => mail.id)).toEqual(["sale"])
})

test("the built app shows the summary, and mail that came while it was closed after the next round", async () => {
  await openApp()
  expect(await mailPage()).toContain("ชวนคุยเวิร์กช็อป")

  receive("later", FRIEND, "คน", "เลื่อนนัดเป็นวันศุกร์")
  gmail.history = [{ historyId: "101", changedIds: ["later"], deletedIds: [] }]
  expect(await mailPage()).not.toContain("เลื่อนนัดเป็นวันศุกร์")
  await round()
  expect(await mailPage()).toContain("เลื่อนนัดเป็นวันศุกร์")
}, 60_000)

test("mail of a sender set to always delete in the app is gone after one round with the app closed", async () => {
  receive("promo-first", PROMO, "โฆษณา", "โปรแรก")
  gmail.history = [{ historyId: "102", changedIds: ["promo-first"], deletedIds: [] }]
  await round()
  expect(await mailPage()).toContain("โปรแรก")
  await callApp(web?.port ?? 0, "saveRulesFn", [{ senderId: PROMO, rule: "drop" }])
  await closeApp()

  receive("promo-next", PROMO, "โฆษณา", "โปรถัดไป")
  receive("promo-alike", PROMO_ALIKE, "โฆษณา", "โปรคนอื่น")
  receive("promo-unread", PROMO, "ไม่รู้จัก", "อ่านไม่ได้")
  gmail.history = [
    { historyId: "103", changedIds: ["promo-next", "promo-alike", "promo-unread"], deletedIds: [] },
  ]
  await round()

  const promoTrashed = [...gmail.messages.values()]
    .filter((mail) => mail.id.startsWith("promo") && mail.labelIds.includes("TRASH"))
    .map((mail) => mail.id)
  expect(promoTrashed).toEqual(["promo-first", "promo-next"])
  const move = { command: "rule-trash", count: 1, result: "ok", orderedBy: "worker" }
  expect(withStore(dataDir, accountId, (store) => store.commandLog()).slice(-2)).toMatchObject([move, move])

  await openApp()
  const page = await mailPage()
  expect(page).not.toContain("โปรแรก")
  expect(page).not.toContain("โปรถัดไป")
  expect(page).toContain("โปรคนอื่น")
  expect(page).toContain("Subject promo-unread")
}, 60_000)

test("a reply whose answer is lost on the line goes out once, also when it is sent again", async () => {
  receive("ask-cut", FRIEND, "คน", "ถามตอนเน็ตหลุด")
  gmail.history = [{ historyId: "104", changedIds: ["ask-cut"], deletedIds: [] }]
  await round()
  const sentBefore = gmail.sent.length
  const send = () => callApp(web?.port ?? 0, "sendReplyFn", { mailId: "ask-cut", body: "ได้ครับ" })
  fake.cutTheLineAfterNextSend()
  await expect(send()).rejects.toThrow("sending the reply")
  expect(gmail.sent).toHaveLength(sentBefore + 1)
  expect(await mailPage()).toContain("ถามตอนเน็ตหลุด")
  await send()
  expect(gmail.sent).toHaveLength(sentBefore + 1)
  expect(await mailPage()).not.toContain("ถามตอนเน็ตหลุด")
}, 60_000)

test("answered mail is gone from the opened app, also when Gmail answered it, until the person writes again", async () => {
  receive("ask-page", FRIEND, "คน", "ถามในแอป")
  receive("ask-gmail", FRIEND, "คน", "ถามในจีเมล")
  gmail.history = [{ historyId: "104", changedIds: ["ask-page", "ask-gmail"], deletedIds: [] }]
  await round()
  expect(await mailPage()).toContain("ถามในแอป")
  expect(await mailPage()).toContain("ถามในจีเมล")

  await callApp(web?.port ?? 0, "sendReplyFn", { mailId: "ask-page", body: "ได้" })
  expect(gmail.sent.map(({ threadId }) => threadId)).toEqual(["thread-ask-cut", "thread-ask-page"])
  await closeApp()
  await openApp()
  expect(await mailPage()).not.toContain("ถามในแอป")

  const later = (id: string, threadId: string, labelIds: Array<string>) => {
    receive(id, FRIEND, "คน", `สรุป-${id}`, labelIds)
    const message = gmail.messages.get(id)
    if (message) gmail.messages.set(id, { ...message, threadId, internalDate: String(Date.now()) })
  }
  later("from-gmail", "thread-ask-gmail", ["SENT"])
  later("asks-again", "thread-ask-page", ["INBOX"])
  gmail.history = [{ historyId: "105", changedIds: ["sent-1", "from-gmail", "asks-again"], deletedIds: [] }]
  await round()
  const page = await mailPage()
  expect(page).not.toContain("ถามในแอป")
  expect(page).not.toContain("ถามในจีเมล")
  expect(page).toContain("สรุป-asks-again")
}, 60_000)
