import { execFileSync, spawn } from "node:child_process"
import { X509Certificate } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { appPath } from "../src/base-path"
import { positiveNumber } from "../src/gmail/config"
import {
  APP_ORIGIN,
  SERVE_PORT,
  caddyArgs,
  caddyConfig,
  certificateFile,
  installArgs,
  listensElsewhere,
  lsofField,
  mailboxCaddyPids,
  needsRoot,
  otherEntries,
  portState,
  uninstallArgs,
} from "./serve-plan"
import type { PortState, ServeStatus } from "./serve-plan"

const HOME = os.homedir()
const DEFAULT_WAIT_SECONDS = 45
const WAIT_MS =
  positiveNumber(process.env.MAILBOX_SERVE_WAIT_SECONDS, DEFAULT_WAIT_SECONDS) *
  1000
const STOP_WAIT_MS = 10_000
const POLL_MS = 500
const HTTP_OK = "200"

function run(program: string, args: Array<string>) {
  return execFileSync(program, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  })
}

function readStatus() {
  const text = run("tailscale", ["serve", "status", "--json"]).trim()
  return JSON.parse(text || "{}") as ServeStatus
}

function hostName() {
  const text = run("tailscale", ["status", "--json", "--peers=false"])
  const { Self } = JSON.parse(text) as { Self?: { DNSName?: string } }
  if (!Self?.DNSName) throw new Error("tailscale has no name for this machine")
  return Self.DNSName.replace(/\.$/, "")
}

function writeServe(args: Array<string>) {
  try {
    run("tailscale", args)
  } catch (error) {
    if (!needsRoot(String((error as { stderr?: unknown }).stderr))) throw error
    if (!process.stdin.isTTY)
      throw new Error(
        `sudo is needed for "tailscale ${args.join(" ")}" and there is no terminal to ask in, so ${SERVE_PORT} was left as it is: run this again in a terminal`,
        { cause: error }
      )
    console.log("tailscale asks for root, running it again with sudo")
    const tailscale = run("which", ["tailscale"]).trim()
    execFileSync("sudo", [tailscale, ...args], { stdio: "inherit" })
  }
}

function changeServe(args: Array<string>, host: string, wanted: PortState) {
  const before = otherEntries(readStatus())
  writeServe(args)
  const after = readStatus()
  if (otherEntries(after) !== before)
    throw new Error("tailscale serve entries on other ports changed")
  if (portState(after, host) !== wanted)
    throw new Error(`tailscale serve did not take the change on ${SERVE_PORT}`)
}

function refuseForeignEntry(state: PortState) {
  if (state === "other")
    throw new Error(
      `tailscale serve has another entry on ${SERVE_PORT}, nothing was changed`
    )
}

function lsof(args: Array<string>) {
  try {
    return run("lsof", ["-nP", ...args])
  } catch (error) {
    if ((error as { status?: unknown }).status === 1) return ""
    throw error
  }
}

function runningCaddies() {
  return mailboxCaddyPids(run("ps", ["-axwwo", "pid=,command="]), HOME)
}

function findCaddies() {
  const caddies = runningCaddies()
  const listeners = lsof([`-iTCP:${SERVE_PORT}`, "-sTCP:LISTEN", "-Fp"])
  const strangers = lsofField(listeners, "p").filter(
    (pid) => !caddies.includes(Number(pid))
  )
  if (strangers.length > 0)
    throw new Error(
      `port ${SERVE_PORT} is held by ${strangers.join(", ")}, which is not the mailbox caddy, nothing was changed`
    )
  for (const pid of caddies) {
    const names = lsof(["-a", "-p", `${pid}`, "-iTCP", "-sTCP:LISTEN", "-Fn"])
    if (listensElsewhere(lsofField(names, "n")))
      throw new Error(
        `caddy ${pid} also serves another port, nothing was changed`
      )
  }
  return caddies
}

async function until(done: () => boolean, waitMs: number) {
  const deadline = Date.now() + waitMs
  while (!done()) {
    if (Date.now() >= deadline) return false
    await sleep(POLL_MS)
  }
  return true
}

function signal(pids: Array<number>, name: NodeJS.Signals) {
  runningCaddies()
    .filter((pid) => pids.includes(pid))
    .forEach((pid) => process.kill(pid, name))
}

async function stopCaddies(pids: Array<number>) {
  const gone = () => !runningCaddies().some((pid) => pids.includes(pid))
  signal(pids, "SIGTERM")
  if (!(await until(gone, STOP_WAIT_MS))) signal(pids, "SIGKILL")
  if (!(await until(gone, STOP_WAIT_MS)))
    throw new Error(`caddy ${pids.join(", ")} does not stop`)
  console.log(`stopped mailbox caddy ${pids.join(", ")}`)
}

function answers(url: string) {
  try {
    const args = ["-s", "-o", "/dev/null", "-m", "10", "-w", "%{http_code}"]
    return run("curl", [...args, url]).trim() === HTTP_OK
  } catch {
    return false
  }
}

function linkOf(host: string) {
  return `https://${host}:${SERVE_PORT}${appPath("/")}`
}

function linkAnswers(host: string) {
  return until(() => answers(linkOf(host)), WAIT_MS)
}

function stateNow(host: string) {
  const served = portState(readStatus(), host) === "app"
  const caddy = runningCaddies().length > 0
  return [
    `tailscale serve ${served ? "has" : "does not have"} ${SERVE_PORT}`,
    `the mailbox caddy is ${caddy ? "running" : "stopped"}`,
    `${linkOf(host)} ${answers(linkOf(host)) ? "answers" : "does not answer"}`,
  ].join(", ")
}

function succeeds(program: string, args: Array<string>) {
  try {
    run(program, args)
    return true
  } catch {
    return false
  }
}

function caddyProblem(host: string) {
  const config = caddyConfig(HOME)
  if (!succeeds("which", ["caddy"])) return "caddy is not installed"
  if (!existsSync(config)) return `${config} is missing`
  if (!succeeds("caddy", caddyArgs("validate", HOME)))
    return `caddy does not accept ${config}`
  const file = certificateFile(readFileSync(config, "utf8"))
  if (!file) return `${config} names no certificate`
  const certificate = new X509Certificate(
    readFileSync(path.resolve(HOME, file))
  )
  if (new Date(certificate.validTo).getTime() <= Date.now())
    return `the certificate of the caddy expired on ${certificate.validTo}`
  if (!certificate.checkHost(host))
    return `the certificate of the caddy is not for ${host}`
  return undefined
}

async function caddyServes(host: string) {
  if (runningCaddies().length > 0) return linkAnswers(host)
  const caddy = spawn("caddy", caddyArgs("run", HOME), {
    detached: true,
    stdio: "ignore",
    cwd: HOME,
  })
  caddy.on("error", (error) => console.error(error.message)).unref()
  if (await linkAnswers(host)) return true
  if (caddy.pid) await stopCaddies([caddy.pid])
  return false
}

async function stopAndCheck(host: string, caddies: Array<number>) {
  if (caddies.length > 0) await stopCaddies(caddies)
  if (!(await linkAnswers(host)))
    throw new Error(`${linkOf(host)} does not answer through tailscale serve`)
}

function takeOffServe(host: string) {
  if (portState(readStatus(), host) !== "app") return false
  changeServe(uninstallArgs(), host, "free")
  return true
}

function tryTakeOffServe(host: string) {
  try {
    return takeOffServe(host)
  } catch (error) {
    console.error(String(error))
    return false
  }
}

async function undoSwitch(host: string) {
  const problem = caddyProblem(host)
  if (problem) return console.error(`the caddy cannot come back: ${problem}`)
  const removed = tryTakeOffServe(host)
  if (await caddyServes(host)) return
  if (removed) changeServe(installArgs(), host, "app")
  const byHand = [
    `sudo tailscale ${uninstallArgs().join(" ")}`,
    `nohup caddy ${caddyArgs("run", HOME).join(" ")} >/dev/null 2>&1 &`,
  ]
  console.error(`to go back by hand:\n${byHand.join("\n")}`)
}

async function putOnServe(replaceCaddy: boolean) {
  const host = hostName()
  const state = portState(readStatus(), host)
  refuseForeignEntry(state)
  const caddies = findCaddies()
  if (caddies.length > 0 && !replaceCaddy)
    return console.log(
      `the mailbox caddy still holds ${SERVE_PORT}, nothing was changed there: npm run serve:install moves it to tailscale serve`
    )
  if (!(await until(() => answers(`${APP_ORIGIN}${appPath("/")}`), WAIT_MS)))
    throw new Error(
      `the app does not answer on ${APP_ORIGIN}, nothing was changed`
    )
  if (state === "free") changeServe(installArgs(), host, "app")
  try {
    await stopAndCheck(host, caddies)
  } catch (cause) {
    if (caddies.length > 0)
      await undoSwitch(host).catch((error: unknown) =>
        console.error(String(error))
      )
    throw new Error(`not switched: ${stateNow(host)}`, { cause })
  }
  console.log(`tailscale serve answers on ${linkOf(host)}`)
}

async function uninstall() {
  const host = hostName()
  refuseForeignEntry(portState(readStatus(), host))
  takeOffServe(host)
  console.log(`tailscale serve has nothing on ${SERVE_PORT}`)
}

async function restore() {
  const host = hostName()
  refuseForeignEntry(portState(readStatus(), host))
  findCaddies()
  const problem = caddyProblem(host)
  if (problem) throw new Error(`${problem}, nothing was changed`)
  const removed = takeOffServe(host)
  if (await caddyServes(host))
    return console.log(`the mailbox caddy serves ${linkOf(host)} again`)
  try {
    if (removed) changeServe(installArgs(), host, "app")
    await linkAnswers(host)
  } catch (error) {
    console.error(String(error))
  }
  throw new Error(`the caddy did not serve the link: ${stateNow(host)}`)
}

const ACTIONS = new Map([
  ["install", () => putOnServe(true)],
  ["ensure", () => putOnServe(false)],
  ["uninstall", uninstall],
  ["restore", restore],
])
const action = ACTIONS.get(process.argv[2] ?? "")
if (!action)
  throw new Error("Use: serve.ts install | ensure | uninstall | restore")
await action()
