import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { savePublicKey } from "../src/alerts/saved"
import { BASE_PATH } from "../src/base-path"
import { readGmailConfig } from "../src/gmail/config"
import { WATCHER_PROGRAM } from "../watcher/config"
import { SERVE_PORT } from "./serve-plan"
import { hostName } from "./tailnet"
import { bundleWatcher } from "./watcher-bundle"

const WATCHER_MACHINE = process.env.MAILBOX_WATCHER_MACHINE || "jingjork"
const FOLDER = '"$HOME/.local/share/mailbox-watcher"'
const PROGRAM = `${FOLDER}/${WATCHER_PROGRAM}`
const RECEIVE = `umask 077 && mkdir -p ${FOLDER} && cat > ${PROGRAM}.next && mv ${PROGRAM}.next ${PROGRAM}`
const FIND_NODE = "zsh -lic 'command -v node' 2>/dev/null"

function onWatcher(command: string, input?: Buffer) {
  return execFileSync("ssh", [WATCHER_MACHINE, command], {
    encoding: "utf8",
    input: input ?? "",
    stdio: ["pipe", "pipe", "inherit"],
  })
}

function findNode() {
  const node = onWatcher(FIND_NODE)
    .split("\n")
    .filter((line) => line.startsWith("/"))
    .at(-1)
  if (!node) throw new Error(`${WATCHER_MACHINE} has no node`)
  return node.trim()
}

function runWatcher(node: string, ...args: Array<string>) {
  return onWatcher([`"${node}"`, PROGRAM, ...args].join(" "))
}

async function bundledProgram() {
  const folder = mkdtempSync(path.join(os.tmpdir(), "mailbox-watcher-"))
  try {
    return readFileSync(await bundleWatcher(folder))
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

async function install() {
  const appAddress = `https://${hostName()}:${SERVE_PORT}${BASE_PATH}`
  const program = await bundledProgram()
  const node = findNode()
  onWatcher(RECEIVE, program)
  process.stdout.write(runWatcher(node, "install", appAddress))
  savePublicKey(readGmailConfig().dataDir, runWatcher(node, "public-key"))
  console.log(`installed the watcher on ${WATCHER_MACHINE}`)
}

function uninstall() {
  process.stdout.write(runWatcher(findNode(), "uninstall"))
  console.log(`removed the watcher from ${WATCHER_MACHINE}`)
}

const ACTIONS = new Map<string, () => unknown>([
  ["install", install],
  ["uninstall", uninstall],
])
const action = ACTIONS.get(process.argv[2] ?? "")
if (!action) throw new Error("Use: watcher.ts install | uninstall")
await action()
