import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { fingerprintOf } from "@/alerts/fingerprint"
import { loadSubscription, saveSubscription } from "@/alerts/saved"
import { RECHECK_MS } from "../../watcher/config"
import type { Push, PushOutcome } from "../../watcher/push"
import { watchOnce } from "../../watcher/watch"
import { examplePhone } from "../alerts/example-phone"
import { startFakeApp } from "./fake-app"

const STOPPED = "mailbox หยุดทำงาน"
const BACK = "mailbox กลับมาทำงานแล้ว"

let app: Awaited<ReturnType<typeof startFakeApp>>
let sent: Array<Push>
let sentTo: Array<string>
let outcomes: Array<PushOutcome>
let lines: Array<string>
let clock: number
let ownNetwork: boolean
let sleptMs: number

const phone = examplePhone()

beforeEach(async () => {
  app = await startFakeApp()
  saveSubscription(app.dataDir, phone.subscription)
  sent = []
  sentTo = []
  outcomes = []
  lines = []
  clock = Date.UTC(2026, 11, 22)
  ownNetwork = true
  sleptMs = 0
})

afterEach(() => app.stop())

function run() {
  return watchOnce({
    folder: app.folder,
    send: async (_keys, subscription, push) => {
      sent.push(push)
      sentTo.push(subscription.endpoint)
      return outcomes.shift() ?? "sent"
    },
    ownNetworkWorks: async () => ownNetwork,
    wait: async (ms) => {
      clock += ms + sleptMs
    },
    now: () => clock,
    log: (line) => lines.push(line),
  })
}

async function runs(count: number) {
  for (let i = 0; i < count; i += 1) await run()
}

const titles = () => sent.map((push) => push.title)

test.each(["old-mail", "bad-gateway", "silent"] as const)(
  "healthy, %s, healthy again sends exactly two pushes",
  async (broken) => {
    await runs(2)
    expect(titles()).toEqual([])
    app.turn(broken)
    await runs(4)
    expect(titles()).toEqual([STOPPED])
    app.turn("healthy")
    await runs(3)
    expect(titles()).toEqual([STOPPED, BACK])
  }
)

test("a second outage is told again under its own tag", async () => {
  for (const mode of ["healthy", "old-mail", "healthy", "old-mail"] as const) {
    app.turn(mode)
    await run()
    clock += 300_000
  }
  expect(titles()).toEqual([STOPPED, BACK, STOPPED])
  expect(new Set(sent.map((push) => push.tag)).size).toBe(3)
})

test("a push says only that mailbox stopped or is back", async () => {
  await run()
  app.turn("old-mail")
  await run()
  expect(sent).toEqual([{ title: STOPPED, tag: expect.stringMatching(/^stopped-\d+$/) }])
})

test.each(["bad-gateway", "silent"] as const)("one %s answer during a release tells nobody", async (once) => {
  await run()
  app.answerOnce(once)
  await run()
  expect(sent).toEqual([])
  expect(clock).toBe(Date.UTC(2026, 11, 22) + RECHECK_MS)
})

test("does not say singkal stopped when the network of the watcher is down", async () => {
  await run()
  app.turn("silent")
  ownNetwork = false
  await runs(3)
  expect(sent).toEqual([])
  ownNetwork = true
  await run()
  expect(titles()).toEqual([STOPPED])
})

test("does not judge from a check the watcher slept through", async () => {
  await run()
  app.turn("silent")
  sleptMs = 3_600_000
  await run()
  expect(sent).toEqual([])
})

test("a failed push is tried again with the same tag until it is sent, then not again", async () => {
  await run()
  app.turn("old-mail")
  outcomes = ["failed", "failed"]
  await runs(5)
  expect(titles()).toEqual([STOPPED, STOPPED, STOPPED])
  expect(new Set(sent.map((push) => push.tag)).size).toBe(1)
  app.turn("healthy")
  await runs(2)
  expect(titles().slice(3)).toEqual([BACK])
})

test("an outage that ended before any push got out is not told", async () => {
  await run()
  app.turn("old-mail")
  outcomes = ["failed"]
  await run()
  app.turn("healthy")
  await runs(2)
  expect(titles()).toEqual([STOPPED])
})

test("the last subscription is used while singkal is dead", async () => {
  await run()
  app.turn("silent")
  await run()
  expect(sentTo).toEqual([phone.subscription.endpoint])
})

test("a phone that turned alerts on while the mail round was old is told", async () => {
  app.turn("old-mail")
  await run()
  expect(titles()).toEqual([STOPPED])
})

test("a phone that subscribed again gets the next push at its new address", async () => {
  await run()
  const again = examplePhone("https://web.push.apple.com/again")
  saveSubscription(app.dataDir, again.subscription)
  await run()
  app.turn("silent")
  await run()
  expect(sentTo).toEqual([again.subscription.endpoint])
})

test("a subscription that is gone is dropped on both machines and the alert waits for the next one", async () => {
  await run()
  app.turn("silent")
  outcomes = ["gone"]
  await runs(3)
  expect(sentTo).toEqual([phone.subscription.endpoint])
  app.turn("old-mail")
  await runs(2)
  expect(sentTo).toHaveLength(1)
  expect(loadSubscription(app.dataDir)).toBeUndefined()
  const again = examplePhone("https://web.push.apple.com/again")
  saveSubscription(app.dataDir, again.subscription)
  await runs(2)
  expect(sentTo).toEqual([phone.subscription.endpoint, again.subscription.endpoint])
})

test("a phone that turns alerts on after an outage ended is not told about the end", async () => {
  await run()
  app.turn("old-mail")
  await run()
  app.turn("healthy")
  outcomes = ["gone"]
  await runs(2)
  saveSubscription(app.dataDir, examplePhone("https://web.push.apple.com/again").subscription)
  await runs(2)
  expect(titles()).toEqual([STOPPED, BACK])
  expect(sentTo).toEqual([phone.subscription.endpoint, phone.subscription.endpoint])
})

test("the log holds no key and no subscription, and the files are private", async () => {
  await run()
  app.turn("silent")
  outcomes = ["failed", "gone"]
  await runs(4)
  const secrets = [app.keys.publicKey, app.keys.privateKey, phone.subscription.endpoint, phone.subscription.keys.auth]
  secrets.push(phone.subscription.keys.p256dh, await fingerprintOf(phone.subscription.endpoint))
  expect(lines.length).toBeGreaterThan(0)
  secrets.forEach((secret) => expect(lines.join("\n")).not.toContain(secret))
  expect(statSync(app.folder).mode & 0o777).toBe(0o700)
  readdirSync(app.folder).forEach((name) => {
    const file = path.join(app.folder, name)
    expect(existsSync(file) && statSync(file).mode & 0o777, name).toBe(0o600)
    expect(readFileSync(file, "utf8").length).toBeGreaterThan(0)
  })
})
