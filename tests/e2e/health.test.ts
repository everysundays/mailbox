import { execFileSync } from "node:child_process"
import path from "node:path"
import { afterAll, beforeAll, expect, test } from "vitest"
import { BASE_PATH } from "@/base-path"
import { withStore } from "@/gmail/store"
import { accountIdFor, saveAccountFile } from "@/gmail/tokens"
import { FAKE_ADDRESS } from "../gmail/fake-gmail"
import { REPO, getRaw, startServer } from "../web/served-files"
import { launchdEnv, makeAppFolder } from "./app-folder"

const NO_GMAIL = 1
const MINUTE = 60_000

const folder = makeAppFolder({ MAILBOX_SOURCE: "gmail" })
const accountId = accountIdFor(FAKE_ADDRESS)
let web: Awaited<ReturnType<typeof startServer>> | undefined

function git(cwd: string, ...args: Array<string>) {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], {
    cwd,
    encoding: "utf8",
  }).trim()
}

function fetched(minutesAgo: number) {
  withStore(path.join(folder.root, "data"), accountId, (store) =>
    store.setLastSyncAt(Date.now() - minutesAgo * MINUTE)
  )
}

async function health() {
  const { status, body } = await getRaw(web?.port ?? 0, `${BASE_PATH}/api/health`)
  return { status, body, report: JSON.parse(body) as { commit: string; lastRoundAgeSeconds: number } }
}

beforeAll(async () => {
  saveAccountFile(path.join(folder.root, "accounts"), {
    accountId,
    emailAddress: FAKE_ADDRESS,
    tokens: {},
  })
  web = await startServer(
    "npm",
    () => ["start"],
    { ...launchdEnv(folder.home, NO_GMAIL), HOST: "127.0.0.1" },
    folder.root
  )
}, 60_000)

afterAll(() => {
  web?.stop()
  folder.remove()
})

test("the running app answers the commit it was built from, not the HEAD of its folder", async () => {
  git(folder.root, "init", "-q")
  git(folder.root, "commit", "-q", "--allow-empty", "-m", "later")
  const { report } = await health()
  expect(report.commit.replace("-dirty", "")).toBe(git(REPO, "rev-parse", "HEAD"))
  expect(report.commit).not.toContain(git(folder.root, "rev-parse", "HEAD"))
})

test("the running app turns unhealthy when the last round is older than 30 minutes, without account data", async () => {
  fetched(1)
  const fresh = await health()
  expect(fresh.status).toBe(200)
  expect(fresh.report.lastRoundAgeSeconds).toBeGreaterThanOrEqual(60)
  fetched(31)
  const old = await health()
  expect(old.status).toBe(503)
  expect(old.report).toMatchObject({ healthy: false })
  expect(old.body).not.toContain(accountId)
  expect(old.body).not.toContain(FAKE_ADDRESS)
})
