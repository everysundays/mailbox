import path from "node:path"
import { afterAll, expect, test } from "vitest"
import { BASE_PATH } from "@/base-path"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { FAKE_ADDRESS } from "../gmail/fake-gmail"
import { getRaw, startServer } from "../web/served-files"
import { launchdEnv, makeAppFolder } from "./app-folder"

const EXAMPLE_SENDER = "คุณนิด"
const NO_GMAIL = 1

const folder = makeAppFolder({ MAILBOX_SOURCE: "gmail", GOOGLE_CLIENT_ID: "real-looking-id" })
let demo: Awaited<ReturnType<typeof startServer>> | undefined

afterAll(() => {
  demo?.stop()
  folder.remove()
})

test("the demo shows example mail and no connected account, whatever the settings say", async () => {
  saveAccountFile(path.join(folder.root, "accounts"), {
    accountId: accountIdFor(FAKE_ADDRESS),
    emailAddress: FAKE_ADDRESS,
    tokens: {},
  })
  demo = await startServer(
    "npm",
    () => ["run", "demo"],
    { ...launchdEnv(folder.home, NO_GMAIL), MAILBOX_SOURCE: "gmail" },
    folder.root
  )
  const home = await getRaw(demo.port, `${BASE_PATH}/`)
  expect(home.body).toContain(EXAMPLE_SENDER)
  const settings = await getRaw(demo.port, `${BASE_PATH}/settings`)
  expect(settings.status).toBe(200)
  expect(settings.body).not.toContain(FAKE_ADDRESS)
}, 60_000)
