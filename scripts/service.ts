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
import { causeChain } from "../src/gmail/errors"

const LABELS = new Map([
  ["sync", "co.everysundays.mailbox.sync"],
  ["web", "co.everysundays.mailbox.web"],
])
const REPO = path.resolve(import.meta.dirname, "..")
const AGENTS_DIR = path.join(os.homedir(), "Library", "LaunchAgents")
const DOMAIN = `gui/${process.getuid?.() ?? ""}`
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

function target(label: string) {
  return path.join(AGENTS_DIR, `${label}.plist`)
}

function renderPlist(label: string) {
  return readFileSync(template(label), "utf8")
    .replaceAll("__NPM__", escapeXml(npmPath()))
    .replaceAll("__REPO__", escapeXml(REPO))
    .replaceAll("__PATH__", escapeXml(process.env.PATH ?? ""))
    .replaceAll("__NODE_BIN__", escapeXml(nodeBin()))
}

function bootout(label: string) {
  try {
    execFileSync("launchctl", ["bootout", `${DOMAIN}/${label}`])
  } catch (error) {
    console.log(`no running ${label} to stop: ${causeChain(error)}`)
  }
}

function install(label: string) {
  mkdirSync(AGENTS_DIR, { recursive: true })
  mkdirSync(DATA_DIR, { recursive: true })
  writeFileSync(target(label), renderPlist(label))
  bootout(label)
  execFileSync("launchctl", ["bootstrap", DOMAIN, target(label)])
  console.log(`installed ${label}`)
}

function uninstall(label: string) {
  bootout(label)
  rmSync(target(label), { force: true })
  console.log(`removed ${label}`)
}

function render(label: string) {
  process.stdout.write(renderPlist(label))
}

const ACTIONS = new Map([
  ["install", install],
  ["uninstall", uninstall],
  ["render", render],
])
const action = ACTIONS.get(process.argv[2] ?? "")
const label = LABELS.get(process.argv[3] ?? "sync")
if (!action || !label)
  throw new Error("Use: service.ts install | uninstall | render [sync | web]")
action(label)
