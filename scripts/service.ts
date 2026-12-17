import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { causeChain } from "../src/gmail/errors"

const LABEL = "co.everysundays.mailbox.sync"
const REPO = path.resolve(import.meta.dirname, "..")
const TEMPLATE = path.join(REPO, "launchd", `${LABEL}.plist`)
const AGENTS_DIR = path.join(os.homedir(), "Library", "LaunchAgents")
const TARGET = path.join(AGENTS_DIR, `${LABEL}.plist`)
const DOMAIN = `gui/${process.getuid?.() ?? ""}`
const DATA_DIR = path.join(REPO, "data")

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

function renderPlist() {
  return readFileSync(TEMPLATE, "utf8")
    .replaceAll("__NPM__", escapeXml(npmPath()))
    .replaceAll("__REPO__", escapeXml(REPO))
    .replaceAll("__PATH__", escapeXml(process.env.PATH ?? ""))
}

function bootout() {
  try {
    execFileSync("launchctl", ["bootout", `${DOMAIN}/${LABEL}`])
  } catch (error) {
    console.log(`no running ${LABEL} to stop: ${causeChain(error)}`)
  }
}

function install() {
  mkdirSync(AGENTS_DIR, { recursive: true })
  mkdirSync(DATA_DIR, { recursive: true })
  writeFileSync(TARGET, renderPlist())
  bootout()
  execFileSync("launchctl", ["bootstrap", DOMAIN, TARGET])
  console.log(`installed ${LABEL}`)
}

function uninstall() {
  bootout()
  rmSync(TARGET, { force: true })
  console.log(`removed ${LABEL}`)
}

const ACTIONS = new Map([
  ["install", install],
  ["uninstall", uninstall],
])
const action = ACTIONS.get(process.argv[2] ?? "")
if (!action) throw new Error("Use: service.ts install | uninstall")
action()
