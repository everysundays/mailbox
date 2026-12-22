import { execFileSync } from "node:child_process"
import { accessSync, constants, existsSync, statSync } from "node:fs"
import path from "node:path"
import { afterAll, beforeAll, expect, test } from "vitest"
import { alertSettings, loadPublicKey, savePublicKey, saveSubscription } from "@/alerts/saved"
import { loadKeys, loadSettings, saveSettings } from "../../watcher/folder"
import { examplePhone } from "../alerts/example-phone"
import { startFakeApp } from "./fake-app"
import { startPushService } from "./push-service"
import { LABEL, makeWatcherMachine } from "./watcher-machine"

const FIVE_MINUTES = 300
const INSTALL_TIMEOUT_MS = 60_000

interface WatcherPlist {
  Label: string
  ProgramArguments: Array<string>
  RunAtLoad: boolean
  StartInterval: number
  StandardOutPath: string
}

const machine = makeWatcherMachine()
let first: Awaited<ReturnType<typeof machine.service>>

function installedPlist() {
  const file = machine.at("jingjork", "Library", "LaunchAgents", `${LABEL}.plist`)
  const json = execFileSync("plutil", ["-convert", "json", "-o", "-", file], { encoding: "utf8" })
  return JSON.parse(json) as WatcherPlist
}

beforeAll(async () => {
  first = await machine.service("install")
}, INSTALL_TIMEOUT_MS)

afterAll(() => machine.remove())

test("one command on singkal installs a watcher on jingjork that launchd runs every 5 minutes", () => {
  expect(first).toMatchObject({ code: 0 })
  expect(new Set(machine.read("ssh-machines").trim().split("\n"))).toEqual(new Set(["jingjork"]))
  const plist = installedPlist()
  expect(plist).toMatchObject({ Label: LABEL, RunAtLoad: true, StartInterval: FIVE_MINUTES })
  expect(plist.ProgramArguments.slice(1)).toEqual([path.join(machine.folder, "watcher.mjs"), "check"])
  expect(plist.ProgramArguments[0]).toBe(machine.at("node", "bin", "node"))
  accessSync(plist.ProgramArguments[0], constants.X_OK)
  accessSync(plist.ProgramArguments[1], constants.R_OK)
  expect(path.dirname(plist.StandardOutPath)).toBe(machine.folder)
  expect(existsSync(machine.at("loaded"))).toBe(true)
  expect(loadSettings(machine.folder)).toEqual({ appAddress: "https://singkal.example.ts.net:5443/mailbox" })
})

test("the private key stays on jingjork in a private folder, singkal gets the public one, nothing is printed", () => {
  const keys = loadKeys(machine.folder)
  expect(loadPublicKey(machine.dataDir)).toBe(keys.publicKey)
  expect(statSync(machine.folder).mode & 0o777).toBe(0o700)
  expect(statSync(path.join(machine.folder, "keys.json")).mode & 0o777).toBe(0o600)
  expect(first.output).not.toContain(keys.privateKey)
  expect(first.output).not.toContain(keys.publicKey)
  expect(machine.read("singkal", "data", "alert-public-key.json")).not.toContain(keys.privateKey)
})

test("the installed program sends one encrypted alert per change across restarts", async () => {
  const app = await startFakeApp()
  const push = await startPushService()
  try {
    const keys = loadKeys(machine.folder)
    const phone = examplePhone(push.endpoint)
    const installedFor = loadSettings(machine.folder)
    savePublicKey(app.dataDir, keys.publicKey)
    saveSubscription(app.dataDir, phone.subscription)
    saveSettings(machine.folder, { appAddress: loadSettings(app.folder).appAddress })
    const check = () =>
      machine.runInstalled(installedPlist().ProgramArguments, { ...push.trust, MAILBOX_WATCHER_RECHECK_MS: "10" })

    const outputs = [await check()]
    app.turn("silent")
    push.answerOnce(500)
    outputs.push(await check(), await check(), await check())
    app.turn("healthy")
    outputs.push(await check(), await check())
    saveSettings(machine.folder, installedFor)

    expect(outputs.map(({ code }) => code)).toEqual([0, 0, 0, 0, 0, 0])
    expect(push.received.map(({ body }) => phone.open(body).title)).toEqual(["mailbox หยุดทำงาน", "mailbox หยุดทำงาน", "mailbox กลับมาทำงานแล้ว"])
    expect(push.received[0].authorization).toMatch(new RegExp(`^vapid t=.+, k=${keys.publicKey}$`))
    const output = outputs.map((outcome) => outcome.output).join("\n")
    expect(output).toContain("alert sent")
    ;[keys.publicKey, keys.privateKey, "secret-phone", phone.subscription.keys.auth].forEach((secret) =>
      expect(output).not.toContain(secret)
    )
  } finally {
    app.stop()
    push.stop()
  }
}, INSTALL_TIMEOUT_MS)

test("installing again replaces the job and keeps the keys the phone subscribed with", async () => {
  const before = loadKeys(machine.folder)
  expect(await machine.service("install")).toMatchObject({ code: 0 })
  expect(loadKeys(machine.folder)).toEqual(before)
  expect(machine.read("launchctl")).toContain("bootout")
}, INSTALL_TIMEOUT_MS)

test("does not install where tailscale cannot be asked, because every outage would look like its own", async () => {
  machine.setTailnet({ BackendState: "Stopped", Self: { Online: false, DNSName: "singkal.example.ts.net." } })
  const refused = await machine.service("install")
  expect(refused.code).not.toBe(0)
  expect(refused.output).toContain("tailscale is not running here")
}, INSTALL_TIMEOUT_MS)

test("uninstalling stops the job, removes it and its secrets, and the page knows there is no watcher", async () => {
  saveSubscription(machine.dataDir, examplePhone("https://web.push.apple.com/secret-phone").subscription)
  expect(await machine.service("uninstall")).toMatchObject({ code: 0 })
  expect(existsSync(machine.at("loaded"))).toBe(false)
  expect(existsSync(machine.at("jingjork", "Library", "LaunchAgents", `${LABEL}.plist`))).toBe(false)
  expect(existsSync(machine.folder)).toBe(false)
  expect(await alertSettings(machine.dataDir)).toEqual({ publicKey: null, savedFingerprint: null })
}, INSTALL_TIMEOUT_MS)
