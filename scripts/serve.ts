import { execFileSync } from "node:child_process"
import { readFileSync, rmSync } from "node:fs"
import {
  installArgs,
  isMailboxCaddy,
  otherPorts,
  parsePid,
  servesApp,
  servesNothing,
  statusArgs,
  uninstallArgs,
} from "./serve-plan"
import type { ServeStatus } from "./serve-plan"

function tailscale(args: Array<string>) {
  return execFileSync("tailscale", args, { encoding: "utf8" })
}

function readStatus(): ServeStatus {
  const text = tailscale(statusArgs()).trim()
  return text ? (JSON.parse(text) as ServeStatus) : {}
}

function processCommand(pid: number) {
  try {
    return execFileSync("ps", ["-o", "command=", "-p", String(pid)], {
      encoding: "utf8",
    }).trim()
  } catch {
    return ""
  }
}

function stopCaddy(pidFile: string) {
  const pid = parsePid(readFileSync(pidFile, "utf8"))
  if (!pid) throw new Error(`no pid in ${pidFile}`)
  const command = processCommand(pid)
  if (!command) {
    console.log(`caddy ${pid} is not running`)
    rmSync(pidFile, { force: true })
    return
  }
  if (!isMailboxCaddy(command))
    throw new Error(`pid ${pid} is not the mailbox caddy: ${command}`)
  process.kill(pid, "SIGTERM")
  rmSync(pidFile, { force: true })
  console.log(`stopped mailbox caddy ${pid}`)
}

function change(args: Array<string>, done: (status: ServeStatus) => boolean) {
  const before = otherPorts(readStatus())
  console.log(tailscale(args).trim())
  const after = readStatus()
  if (otherPorts(after) !== before)
    throw new Error("serve entries on other ports changed")
  if (!done(after)) throw new Error("serve status does not match")
}

function install(caddyPidFile?: string) {
  change(installArgs(), servesApp)
  console.log("installed tailscale serve on 5443")
  if (caddyPidFile) stopCaddy(caddyPidFile)
}

function uninstall() {
  if (servesNothing(readStatus())) {
    console.log("nothing served on 5443")
    return
  }
  change(uninstallArgs(), servesNothing)
  console.log("removed tailscale serve on 5443")
}

function option(name: string) {
  const index = process.argv.indexOf(name)
  return index === -1 ? undefined : process.argv[index + 1]
}

const ACTIONS = new Map([
  ["install", () => install(option("--caddy-pidfile"))],
  ["uninstall", uninstall],
])
const action = ACTIONS.get(process.argv[2] ?? "")
if (!action)
  throw new Error("Use: serve.ts install [--caddy-pidfile <path>] | uninstall")
action()
