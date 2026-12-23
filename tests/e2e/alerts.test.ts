import path from "node:path"
import { afterAll, beforeAll, expect, test } from "vitest"
import { signOrder } from "@/alerts/order"
import { loadSubscription, savePublicKey } from "@/alerts/saved"
import { BASE_PATH } from "@/base-path"
import { exampleKeys, examplePhone } from "../alerts/example-phone"
import { getRaw, startServer } from "../web/served-files"
import { callApp } from "./app-call"
import { launchdEnv, makeAppFolder } from "./app-folder"

const NO_GMAIL = 1
const ORDER_PATH = `${BASE_PATH}/api/alerts/subscription`

const folder = makeAppFolder({ MAILBOX_SOURCE: "gmail" })
const dataDir = path.join(folder.root, "data")
const keys = exampleKeys()
let web: Awaited<ReturnType<typeof startServer>> | undefined

const port = () => web?.port ?? 0

beforeAll(async () => {
  savePublicKey(dataDir, keys.publicKey)
  const env = { ...launchdEnv(folder.home, NO_GMAIL), HOST: "127.0.0.1" }
  web = await startServer("npm", () => ["start"], env, folder.root)
}, 60_000)

afterAll(() => {
  web?.stop()
  folder.remove()
})

test("the running app saves the subscription of the phone and hands it only to the watcher", async () => {
  const { subscription } = examplePhone()
  await callApp(port(), "saveSubscriptionFn", subscription)
  expect(await getRaw(port(), ORDER_PATH)).toEqual({ status: 401, body: "" })
  const authorization = signOrder(keys, { method: "GET", fingerprint: "" })
  const answer = await fetch(`http://127.0.0.1:${port()}${ORDER_PATH}`, { headers: { authorization } })
  expect(await answer.json()).toEqual(subscription)
})

test("the running app refuses an address that is no push service", async () => {
  const before = loadSubscription(dataDir)
  const { subscription } = examplePhone("https://127.0.0.1/other")
  await expect(callApp(port(), "saveSubscriptionFn", subscription)).rejects.toThrow("push subscription of a phone")
  expect(loadSubscription(dataDir)).toEqual(before)
})

test("the running app serves the alert worker for the whole app", async () => {
  const worker = await fetch(`http://127.0.0.1:${port()}${BASE_PATH}/alerts-worker.js`)
  expect(worker.status).toBe(200)
  expect(worker.headers.get("content-type")).toContain("javascript")
})
