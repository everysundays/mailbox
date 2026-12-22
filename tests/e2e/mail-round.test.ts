import { execFile } from "node:child_process"
import path from "node:path"
import { promisify } from "node:util"
import { afterAll, beforeAll, expect, test } from "vitest"
import { readInsights } from "@/ai/insights"
import { BASE_PATH } from "@/base-path"
import { withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "../gmail/fake-gmail"
import { getRaw, startServer } from "../web/served-files"
import { launchdEnv, makeAppFolder } from "./app-folder"
import { serveGmail } from "./gmail-server"

const run = promisify(execFile)
const MS_PER_MINUTE = 60_000
const HEARTBEAT_MAX_AGE_MS = 20 * MS_PER_MINUTE
const SHOP = "news@shop.example.test"
const FRIEND = "friend@example.test"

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
  withStore(dataDir, accountId, (store) => store.setSenderRule(SHOP, "drop"))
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
  web = await startServer(
    "npm",
    () => ["start"],
    { ...launchdEnv(folder.home, fake.port), HOST: "127.0.0.1" },
    folder.root
  )
  expect(await mailPage()).toContain("ชวนคุยเวิร์กช็อป")

  receive("later", FRIEND, "คน", "เลื่อนนัดเป็นวันศุกร์")
  gmail.history = [{ historyId: "101", changedIds: ["later"], deletedIds: [] }]
  expect(await mailPage()).not.toContain("เลื่อนนัดเป็นวันศุกร์")
  await round()
  expect(await mailPage()).toContain("เลื่อนนัดเป็นวันศุกร์")
}, 60_000)
