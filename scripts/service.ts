import { execFileSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  AGENTS_DIR,
  SYNC_LABEL,
  WEB_LABEL,
  plistFile,
  startJob,
  stopJob,
} from "./launchd"

const LABELS = new Map([
  ["sync", SYNC_LABEL],
  ["web", WEB_LABEL],
])
const REPO = path.resolve(import.meta.dirname, "..")
const DATA_DIR = path.join(REPO, "data")
const MISE_NODE_BIN = path.join(
  os.homedir(),
  ".local/share/mise/installs/node/lts/bin"
)

function nodeBin() {
  return existsSync(MISE_NODE_BIN) ? MISE_NODE_BIN : path.dirname(process.execPath)
}

function npmPath() {
  return execFileSync("which", ["npm"], { encoding: "utf8" }).trim()
}

const XML_ENTITIES = new Map([
  ["&", "&amp;"],
  ["<", "&lt;"],
  [">", "&gt;"],
  ['"', "&quot;"],
  ["'", "&apos;"],
])

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, (char) => XML_ENTITIES.get(char) ?? char)
}

function template(label: string) {
  return path.join(REPO, "launchd", `${label}.plist`)
}

function renderPlist(label: string) {
  return readFileSync(template(label), "utf8")
    .replaceAll("__NPM__", escapeXml(npmPath()))
    .replaceAll("__REPO__", escapeXml(REPO))
    .replaceAll("__PATH__", escapeXml(process.env.PATH ?? ""))
    .replaceAll("__NODE_BIN__", escapeXml(nodeBin()))
}

async function install(label: string) {
  mkdirSync(AGENTS_DIR, { recursive: true })
  mkdirSync(DATA_DIR, { recursive: true })
  writeFileSync(plistFile(label), renderPlist(label))
  await stopJob(label)
  await startJob(label)
  console.log(`installed ${label}`)
}

async function uninstall(label: string) {
  await stopJob(label)
  rmSync(plistFile(label), { force: true })
  console.log(`removed ${label}`)
}

function render(label: string) {
  process.stdout.write(renderPlist(label))
}

const ACTIONS = new Map<string, (label: string) => unknown>([
  ["install", install],
  ["uninstall", uninstall],
  ["render", render],
])
const action = ACTIONS.get(process.argv[2] ?? "")
const label = LABELS.get(process.argv[3] ?? "sync")
if (!action || !label)
  throw new Error("Use: service.ts install | uninstall | render [sync | web]")
await action(label)
