import { readFileSync } from "node:fs"
import path from "node:path"
import vm from "node:vm"
import { expect, test } from "vitest"
import { REPO } from "../web/served-files"

type Listener = (event: Record<string, unknown>) => void

function startWorker(openWindows: Array<{ focus: () => void }> = []) {
  const listeners = new Map<string, Listener>()
  const shown: Array<unknown> = []
  const opened: Array<string> = []
  const self = {
    addEventListener: (name: string, listener: Listener) => listeners.set(name, listener),
    registration: { showNotification: async (...alert: Array<unknown>) => shown.push(alert) },
    clients: { matchAll: async () => openWindows, openWindow: async (address: string) => opened.push(address) },
  }
  vm.runInNewContext(readFileSync(path.join(REPO, "public", "alerts-worker.js"), "utf8"), { self })
  const fire = async (name: string, event: Record<string, unknown>) => {
    let work: unknown
    listeners.get(name)?.({ ...event, waitUntil: (promise: unknown) => (work = promise) })
    await work
  }
  return { fire, shown, opened }
}

test("shows the alert it was sent, and something even when it cannot be read", async () => {
  const worker = startWorker()
  await worker.fire("push", { data: { json: () => ({ title: "mailbox หยุดทำงาน", tag: "stopped-1" }) } })
  await worker.fire("push", { data: null })
  const icon = "/mailbox/icons/icon-192.png"
  expect(JSON.parse(JSON.stringify(worker.shown))).toEqual([
    ["mailbox หยุดทำงาน", { tag: "stopped-1", icon }],
    ["mailbox", { icon }],
  ])
})

test("a tap on the alert opens the app, or brings the open one forward", async () => {
  const notification = { close: () => undefined }
  const closed = startWorker()
  await closed.fire("notificationclick", { notification })
  expect(closed.opened).toEqual(["/mailbox/"])
  let focused = 0
  const open = startWorker([{ focus: () => (focused += 1) }])
  await open.fire("notificationclick", { notification })
  expect(focused).toBe(1)
  expect(open.opened).toEqual([])
})
