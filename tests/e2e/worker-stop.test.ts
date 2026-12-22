import { spawn } from "node:child_process"
import { once } from "node:events"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { FAKE_ADDRESS, FakeGmail, fakeMessage } from "../gmail/fake-gmail"
import { launchdEnv, makeAppFolder } from "./app-folder"
import { serveGmail } from "./gmail-server"

const SHOP = "news@shop.example.test"
const accountId = accountIdFor(FAKE_ADDRESS)

let gmail: FakeGmail
let folder: ReturnType<typeof makeAppFolder>
let fake: Awaited<ReturnType<typeof serveGmail>>

function startRound() {
  return spawn(process.execPath, ["--env-file=.env", "--import", "tsx", "scripts/sync.ts", "--once"], {
    cwd: folder.root,
    env: launchdEnv(folder.home, fake.port),
    stdio: "ignore",
  })
}

function moves() {
  return withStore(path.join(folder.root, "data"), accountId, (store) =>
    store.commandLog().map(({ command, count, result, orderedBy }) => [command, count, result, orderedBy])
  )
}

function trashed() {
  return [...gmail.messages.values()].filter((mail) => mail.labelIds.includes("TRASH"))
}

beforeEach(async () => {
  gmail = new FakeGmail()
  for (const id of ["one", "two", "three"]) {
    gmail.messages.set(id, fakeMessage(id, { internalDate: String(Date.now()) }))
    gmail.bodies.set(id, "kind-is-โฆษณา summary-is-ลดราคา")
  }
  folder = makeAppFolder({
    GOOGLE_CLIENT_ID: "fake-id",
    GOOGLE_CLIENT_SECRET: "fake-secret",
    GOOGLE_REDIRECT_URI: "http://127.0.0.1/callback",
  })
  fake = await serveGmail(gmail)
  saveAccountFile(path.join(folder.root, "accounts"), {
    accountId,
    emailAddress: FAKE_ADDRESS,
    tokens: { access_token: "fake-access" },
  })
  withStore(path.join(folder.root, "data"), accountId, (store) => store.setSenderRule(SHOP, "drop"))
})

afterEach(() => {
  fake.stop()
  folder.remove()
})

test.each(["SIGTERM", "SIGKILL"] as const)(
  "a worker stopped by %s during the second move has logged the first, and the next round moves the rest",
  async (signal) => {
    const trash = gmail.trashMessage.bind(gmail)
    let asked = 0
    const worker = startRound()
    gmail.trashMessage = async (id) => {
      asked += 1
      if (asked === 1) return trash(id)
      worker.kill(signal)
      return new Promise(() => {})
    }
    await once(worker, "exit")
    expect(asked).toBe(2)
    expect(trashed()).toHaveLength(1)
    expect(moves()).toEqual([["rule-trash", 1, "ok", "worker"]])

    gmail.trashMessage = trash
    await once(startRound(), "exit")
    expect(trashed()).toHaveLength(3)
    expect(moves()).toEqual(Array.from({ length: 3 }, () => ["rule-trash", 1, "ok", "worker"]))
  },
  60_000
)
