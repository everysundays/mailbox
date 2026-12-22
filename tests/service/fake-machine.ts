import { execFile, execFileSync, spawn } from "node:child_process"
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import net from "node:net"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { REPO } from "../web/served-files"

export const SYNC = "co.everysundays.mailbox.sync"
export const WEB = "co.everysundays.mailbox.web"
export const PRIVATE_FILES = ["accounts/one.json", "data/one.sqlite", ".env", ".env.local"]
export const SECRET = "secret-content"

const EXECUTABLE = 0o755
const REAL_LAUNCHCTL_DIR = "/bin"
const IGNORED = "node_modules\ndist\n/data/\n/accounts/\n.env*\n"
const POLLS_UNTIL_GONE = 2
export const KILLED = -1

const FAKE_HEADER = `#!${process.execPath}
const { spawn, execFileSync } = require("node:child_process")
const fs = require("node:fs")
const path = require("node:path")
const { FAKE_ROOT: root, PORT } = process.env
const live = path.join(root, "live")
const read = (file) => fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : "none"
const stateOf = (label) => path.join(root, "jobs", label)
const files = () => [read(path.join(live, "node_modules", "version")), read(path.join(live, "dist", "version"))].join("+")
const running = () => fs.readdirSync(path.join(root, "jobs")).map((label) => label.split(".").pop()).join("+") || "nothing"
const log = (line) => fs.appendFileSync(path.join(root, "log"), line + " | files " + files() + " | running " + running() + "\\n")
const setting = (name) => read(path.join(root, name))
`

const FAKE_LAUNCHCTL = `${FAKE_HEADER}
const [verb, first, plist] = process.argv.slice(2)
const label = verb === "bootstrap" ? path.basename(plist, ".plist") : first.split("/").pop()
const job = label.split(".").pop()
const file = stateOf(label)
const fail = (status, text) => { console.error(text); process.exit(status) }
const save = (state) => fs.writeFileSync(file, JSON.stringify(state))
const load = () => JSON.parse(fs.readFileSync(file, "utf8"))
const alive = (state) => {
  if (state.closing || job !== "web") return !state.closing
  try { process.kill(state.pid, 0); return true } catch { return false }
}
if (verb === "print") {
  if (!fs.existsSync(file)) fail(113, 'Could not find service "' + label + '"')
  const state = load()
  if (state.closing === 1) { fs.rmSync(file); log("gone " + job) }
  else if (state.closing) save({ ...state, closing: state.closing - 1 })
  if (state.crashes) save({ ...state, pid: state.pid + 1 })
  if (alive(state)) console.log("gui/0/" + label + " = {\\n\\tstate = running\\n\\tpid = " + state.pid + "\\n}")
}
if (verb === "bootout") {
  if (!fs.existsSync(file)) fail(3, "Boot-out failed: 3: No such process")
  log("stop " + job)
  const { pid } = load()
  try { if (job === "web") process.kill(pid) } catch (error) { log("already dead " + job) }
  save({ closing: ${POLLS_UNTIL_GONE} })
}
if (verb === "bootstrap") {
  const refusals = Number(setting("refuse-" + job)) || 0
  if (refusals) fs.writeFileSync(path.join(root, "refuse-" + job), String(refusals - 1))
  if (refusals || fs.existsSync(file)) { log("refused " + job); fail(5, "Bootstrap failed: 5: Input/output error") }
  const web = job === "web" && spawn(process.execPath, [path.join(root, "web.cjs")], { cwd: live, detached: true, stdio: "ignore" })
  if (web) web.unref()
  save({ pid: web ? web.pid : 1000, crashes: !web && read(path.join(live, "worker")) === "crashes" })
  log("start " + job)
}
`

const FAKE_NPM = `${FAKE_HEADER}
const step = process.argv.slice(2).join(" ")
log(step)
if (step.startsWith(setting("npm-fails"))) process.exit(1)
const folder = path.join(process.cwd(), step.startsWith("ci") ? "node_modules" : "dist")
fs.mkdirSync(folder)
fs.writeFileSync(path.join(folder, "version"), read(path.join(process.cwd(), "version")))
if (!step.startsWith("ci")) fs.writeFileSync(path.join(folder, "commit"), execFileSync("git", ["rev-parse", "HEAD"]))
`

const FAKE_GIT = `${FAKE_HEADER}
const args = process.argv.slice(2)
const git = (...more) => execFileSync(process.env.REAL_GIT, more)
const { pid, ppid } = process
const breakMerge = () => {
  const commit = args[args.length - 1]
  for (const name of ["version", "added"]) fs.writeFileSync(name, git("show", commit + ":" + name))
  fs.writeFileSync(path.join(".git", "index.lock"), "")
}
if (args.includes("merge")) {
  const how = setting("merge")
  if (how === "dies" || how === "kills-deploy") breakMerge()
  if (how === "kills-deploy") process.kill(ppid, "SIGKILL")
  if (how === "dies" || how === "kills-deploy") process.kill(pid, "SIGKILL")
  if (how === "slow") {
    fs.writeFileSync("version", "half")
    fs.writeFileSync(path.join(root, "merging"), "")
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500)
    fs.writeFileSync("version", git("show", "HEAD:version"))
  }
}
if (args.includes("restore") && setting("restore") === "fails") process.exit(1)
const { status } = require("node:child_process").spawnSync(process.env.REAL_GIT, args, { stdio: "inherit" })
process.exit(status ?? 1)
`

const FAKE_WEB = `
const fs = require("node:fs")
const commit = fs.readFileSync("dist/commit", "utf8").trim()
if (fs.readFileSync("dist/version", "utf8").trim() === "broken") process.exit(1)
require("node:http").createServer((request, response) => {
  if (request.url === "/mailbox") return response.writeHead(301, { location: "/mailbox/" }).end()
  response.statusCode = request.url === "/mailbox/api/health" ? 503 : 200
  response.end(JSON.stringify({ commit, healthy: false }))
}).listen(Number(process.env.PORT), "127.0.0.1")
`

function freePort() {
  return new Promise<number>((resolve) => {
    const probe = net.createServer()
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => resolve(port))
    })
  })
}

export interface Outcome {
  code: number
  output: string
}

function whichGit() {
  return execFileSync("which", ["git"], { encoding: "utf8" }).trim()
}

export async function makeMachine() {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "mailbox-machine-")))
  const at = (...parts: Array<string>) => path.join(root, ...parts)
  const live = at("live")
  const seed = at("seed")
  const env = {
    HOME: at("home"),
    PATH: [
      at("bin"),
      ...(process.env.PATH ?? "").split(path.delimiter).filter((dir) => dir !== REAL_LAUNCHCTL_DIR),
    ].join(path.delimiter),
    PORT: String(await freePort()),
    FAKE_ROOT: root,
    REAL_GIT: whichGit(),
    MAILBOX_DEPLOY_WAIT_MS: "1500",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.test",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.test",
  }

  const git = (cwd: string, ...args: Array<string>) =>
    execFileSync(env.REAL_GIT, args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
  const executable = (name: string, content: string) => {
    writeFileSync(at("bin", name), content)
    chmodSync(at("bin", name), EXECUTABLE)
  }
  const launchctl = (...args: Array<string>) => execFileSync("launchctl", args, { env, stdio: "ignore" })
  const run = (file: string, args: Array<string>, extraEnv: Record<string, string> = {}) =>
    new Promise<Outcome>((resolve) => {
      execFile(process.execPath, [file, ...args], { env: { ...env, ...extraEnv }, cwd: root }, (error, stdout, stderr) =>
        resolve({ code: error ? Number(error.code ?? KILLED) : 0, output: stdout + stderr })
      )
    })
  const deployScript = path.join(REPO, "scripts", "deploy.ts")

  ;["bin", "home/Library/LaunchAgents", "jobs", "seed"].forEach((dir) => mkdirSync(at(dir), { recursive: true }))
  executable("launchctl", FAKE_LAUNCHCTL)
  executable("npm", FAKE_NPM)
  executable("git", FAKE_GIT)
  writeFileSync(at("web.cjs"), FAKE_WEB)
  ;[SYNC, WEB].forEach((label) => writeFileSync(at("home/Library/LaunchAgents", `${label}.plist`), ""))

  const publish = (version: string, extra: Record<string, string> = {}) => {
    Object.entries({ version, ...extra }).forEach(([name, content]) => {
      mkdirSync(path.dirname(path.join(seed, name)), { recursive: true })
      writeFileSync(path.join(seed, name), content)
    })
    git(seed, "add", "--force", ".")
    git(seed, "commit", "-q", "-m", version)
    git(seed, "push", "-q", "origin", "main")
    return git(seed, "rev-parse", "HEAD")
  }

  git(root, "init", "-q", "--bare", "-b", "main", "origin.git")
  git(seed, "init", "-q", "-b", "main")
  git(seed, "remote", "add", "origin", at("origin.git"))
  const first = publish("old", { ".gitignore": IGNORED })
  git(root, "clone", "-q", at("origin.git"), "live")
  ;["node_modules", "dist"].forEach((name) => {
    mkdirSync(path.join(live, name))
    writeFileSync(path.join(live, name, "version"), "old")
  })
  writeFileSync(path.join(live, "dist", "commit"), first)
  PRIVATE_FILES.forEach((name) => {
    mkdirSync(path.dirname(path.join(live, name)), { recursive: true })
    writeFileSync(path.join(live, name), `${SECRET} ${name}`)
  })
  ;[WEB, SYNC].forEach((label) => launchctl("bootstrap", "gui/0", `${label}.plist`))
  rmSync(at("log"))

  return {
    live,
    first,
    git,
    publish,
    set: (name: string, value: string) => writeFileSync(at(name), value),
    log: () => (existsSync(at("log")) ? readFileSync(at("log"), "utf8").trim().split("\n") : []),
    liveFile: (name: string) => readFileSync(path.join(live, name), "utf8"),
    leftovers: () => ["next", "previous", "deploy.pid", "swap.json"].filter((name) => existsSync(at("live.release", name))),
    deploy: (extraEnv?: Record<string, string>) => run(deployScript, [live], extraEnv),
    deployThenCtrlC: async () => {
      const child = spawn(process.execPath, [deployScript, live], { env, cwd: root, detached: true, stdio: "ignore" })
      const ended = new Promise<number>((resolve) => child.once("exit", (code) => resolve(code ?? KILLED)))
      while (!existsSync(at("merging"))) await sleep(10)
      process.kill(-child.pid!, "SIGINT")
      return ended
    },
    clear: (name: string) => rmSync(at(name)),
    installService: (name: string) => {
      const app = at("app")
      ;["scripts", "launchd", "src", "package.json"].forEach((entry) =>
        cpSync(path.join(REPO, entry), path.join(app, entry), { recursive: true })
      )
      symlinkSync(path.join(REPO, "node_modules"), path.join(app, "node_modules"))
      return run(path.join(REPO, "node_modules/tsx/dist/cli.mjs"), [path.join(app, "scripts/service.ts"), "install", name])
    },
    runningCommit: async () => {
      const response = await fetch(`http://127.0.0.1:${env.PORT}/mailbox/api/health`)
      return ((await response.json()) as { commit: string }).commit
    },
    remove: () => {
      ;[WEB, SYNC].filter((label) => existsSync(at("jobs", label))).forEach((label) => launchctl("bootout", `gui/0/${label}`))
      rmSync(root, { recursive: true, force: true })
    },
  }
}
