import { execFile } from "node:child_process"
import path from "node:path"
import { promisify } from "node:util"
import { afterAll, beforeAll, expect, test } from "vitest"
import { readInsights } from "@/ai/insights"
import { withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "../gmail/fake-gmail"
import { launchdEnv, makeAppFolder } from "./app-folder"
import { serveGmail } from "./gmail-server"

const run = promisify(execFile)
const HTTP_FORBIDDEN = 403
const folder = makeAppFolder({
  GOOGLE_CLIENT_ID: "fake-id",
  GOOGLE_CLIENT_SECRET: "fake-secret",
  GOOGLE_REDIRECT_URI: "http://127.0.0.1/callback",
  MAILBOX_SOURCE: "gmail",
})
const accountId = accountIdFor(FAKE_ADDRESS)
const gmail = new FakeGmail(
  ["first", "second"].map((id) => fakeMessage(id, { internalDate: String(Date.now()) }))
)

let fake: Awaited<ReturnType<typeof serveGmail>>

beforeAll(async () => {
  fake = await serveGmail(gmail)
  gmail.bodies.set("first", "kind-is-คน summary-is-สรุปก่อนหยุด")
  saveAccountFile(path.join(folder.root, "accounts"), {
    accountId,
    emailAddress: FAKE_ADDRESS,
    tokens: { access_token: "fake-access" },
  })
})

afterAll(() => {
  fake.stop()
  folder.remove()
})

test("the worker summarises the mail it stored before the quota stopped its fetch", async () => {
  const getMessage = gmail.getMessage.bind(gmail)
  gmail.getMessage = async (id) => {
    if (id === "second") throw Object.assign(new Error("Quota exceeded"), { status: HTTP_FORBIDDEN })
    return getMessage(id)
  }
  const { stdout } = await run("npm", ["run", "sync:once"], {
    cwd: folder.root,
    env: launchdEnv(folder.home, fake.port),
  })
  expect(stdout).toContain(`account ${accountId}: failed`)
  const insights = withStore(path.join(folder.root, "data"), accountId, readInsights)
  expect(insights.get("first")?.summary).toBe("สรุปก่อนหยุด")
}, 60_000)
