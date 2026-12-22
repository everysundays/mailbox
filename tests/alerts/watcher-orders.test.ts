import { mkdtempSync, rmSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { fingerprintOf } from "@/alerts/fingerprint"
import { validateSubscription } from "@/alerts/model"
import { signOrder } from "@/alerts/order"
import type { AlertKeys } from "@/alerts/order"
import { alertSettings, loadSubscription, savePublicKey, saveSubscription } from "@/alerts/saved"
import { answerWatcher } from "@/alerts/watcher-orders"
import { exampleKeys, examplePhone } from "./example-phone"

const NOW = Date.UTC(2026, 11, 22)
const MINUTE = 60_000
const ADDRESS = "http://app.test/mailbox/api/alerts/subscription"

const { subscription } = examplePhone()
let dataDir: string
let keys: AlertKeys

beforeEach(() => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "mailbox-alerts-"))
  keys = exampleKeys()
  savePublicKey(dataDir, keys.publicKey)
  saveSubscription(dataDir, subscription)
})

afterEach(() => rmSync(dataDir, { recursive: true, force: true }))

function ask(method: string, authorization = "", fingerprint = "") {
  const query = fingerprint && `?fingerprint=${fingerprint}`
  return answerWatcher(new Request(`${ADDRESS}${query}`, { method, headers: { authorization } }), dataDir, NOW)
}

test("only the holder of the private key gets the subscription", async () => {
  const order = { method: "GET", fingerprint: "" }
  const answer = await ask("GET", signOrder(keys, order, NOW))
  expect(answer.status).toBe(200)
  expect(answer.headers.get("cache-control")).toBe("no-store")
  expect(await answer.json()).toEqual(subscription)
  const refused = [
    "",
    "Mailbox-Watcher 1.x",
    signOrder(exampleKeys(), order, NOW),
    signOrder(keys, order, NOW - 6 * MINUTE),
    signOrder(keys, { method: "DELETE", fingerprint: "" }, NOW),
  ]
  for (const header of refused) {
    const reply = await ask("GET", header)
    expect(reply.status, header.slice(0, 20)).toBe(401)
    expect(await reply.text()).toBe("")
  }
})

test("a gone subscription is dropped only while it is still the saved one", async () => {
  const drop = async (fingerprint: string) =>
    (await ask("DELETE", signOrder(keys, { method: "DELETE", fingerprint }, NOW), fingerprint)).status
  expect(await drop("another")).toBe(204)
  expect(loadSubscription(dataDir)).toEqual(subscription)
  expect(await drop(await fingerprintOf(subscription.endpoint))).toBe(204)
  expect(loadSubscription(dataDir)).toBeUndefined()
})

test("the subscription is private on disk and the page never gets it back", async () => {
  expect(statSync(path.join(dataDir, "alert-subscription.json")).mode & 0o777).toBe(0o600)
  const settings = JSON.stringify(await alertSettings(dataDir))
  expect(settings).toContain(keys.publicKey)
  ;[subscription.endpoint, subscription.keys.auth, subscription.keys.p256dh].forEach((secret) =>
    expect(settings).not.toContain(secret)
  )
})

test("accepts the push services of phones and refuses any other address without repeating it", () => {
  ;["https://fcm.googleapis.com/fcm/send/a", "https://web.push.apple.com/a"].forEach((endpoint) =>
    expect(validateSubscription({ ...subscription, endpoint })).toEqual({ ...subscription, endpoint })
  )
  const refused = [
    "http://fcm.googleapis.com/a",
    "https://fcm.googleapis.com:8443/a",
    "https://fcm.googleapis.com.example.test/a",
    "https://127.0.0.1/a",
    "secret-text",
  ]
  refused.forEach((endpoint) =>
    expect(() => validateSubscription({ ...subscription, endpoint }), endpoint).toThrow(
      /^Alerts need the push subscription of a phone$/
    )
  )
  expect(() => validateSubscription(null)).toThrow()
  expect(() => validateSubscription({ ...subscription, keys: { p256dh: "short", auth: "short" } })).toThrow()
})
