import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { createAlertDevice } from "@/alerts/device"
import { fingerprintOf } from "@/alerts/fingerprint"
import type { AlertSettings } from "@/alerts/model"
import { exampleKeys, examplePhone } from "./example-phone"

const { publicKey } = exampleKeys()

let settings: AlertSettings
let steps: Array<string>
let current: PushSubscription | null
let made: number

function subscriptionFor(key: Uint8Array) {
  made += 1
  const example = examplePhone(`https://fcm.googleapis.com/fcm/send/${made}`).subscription
  const subscription = {
    ...example,
    options: { applicationServerKey: key.buffer },
    toJSON: () => example,
    unsubscribe: async () => {
      steps.push("unsubscribe")
      current = null
      return true
    },
  }
  return subscription as unknown as PushSubscription
}

function installApp({ installed = true, permission = "default", answer = "granted" } = {}) {
  const registration = {
    pushManager: {
      getSubscription: async () => current,
      subscribe: async (options: { applicationServerKey: Uint8Array }) => {
        steps.push("subscribe")
        current = subscriptionFor(options.applicationServerKey)
        return current
      },
    },
  }
  const notification = {
    permission,
    requestPermission: async () => {
      steps.push("ask")
      notification.permission = answer
      return answer
    },
  }
  vi.stubGlobal("matchMedia", () => ({ matches: installed }))
  vi.stubGlobal("PushManager", class {})
  vi.stubGlobal("Notification", notification)
  vi.stubGlobal("navigator", {
    serviceWorker: {
      register: async (file: string) => steps.push(file),
      ready: Promise.resolve(registration),
      getRegistration: async () => registration,
    },
  })
}

const device = createAlertDevice({
  settings: async () => settings,
  save: async (subscription) => {
    settings = { ...settings, savedFingerprint: await fingerprintOf(subscription.endpoint ?? "") }
  },
})

beforeEach(() => {
  settings = { publicKey, savedFingerprint: null }
  steps = []
  current = null
  made = 0
})

afterEach(() => vi.unstubAllGlobals())

test("is not possible outside the installed app or without web push", async () => {
  expect(await device.state()).toBe("impossible")
  installApp({ installed: false })
  expect(await device.state()).toBe("impossible")
})

test("a tap asks for permission first, subscribes, saves, and turns on", async () => {
  installApp()
  expect(await device.state()).toBe("off")
  expect(steps).toEqual([])
  expect(await device.turnOn()).toBe("on")
  expect(steps).toEqual(["ask", "/mailbox/alerts-worker.js", "subscribe"])
  expect(await device.state()).toBe("on")
})

test("a refused permission is shown and nothing is subscribed", async () => {
  installApp({ answer: "denied" })
  expect(await device.turnOn()).toBe("blocked")
  expect(steps).toEqual(["ask"])
})

test("is off again when the watcher dropped the subscription, has a new key, or another phone took over", async () => {
  installApp()
  await device.turnOn()
  const saved = settings
  settings = { ...saved, savedFingerprint: null }
  expect(await device.state()).toBe("off")
  settings = { ...saved, savedFingerprint: "another-phone" }
  expect(await device.state()).toBe("off")
  settings = { ...saved, publicKey: exampleKeys().publicKey }
  expect(await device.state()).toBe("off")
})

test("turning on again replaces the old subscription with a new address", async () => {
  installApp()
  await device.turnOn()
  settings = { ...settings, savedFingerprint: null }
  steps = []
  expect(await device.turnOn()).toBe("on")
  expect(steps).toEqual(["ask", "/mailbox/alerts-worker.js", "unsubscribe", "subscribe"])
  expect(made).toBe(2)
})

test("says so when no watcher is installed yet", async () => {
  installApp()
  settings = { publicKey: null, savedFingerprint: null }
  expect(await device.state()).toBe("noWatcher")
})
