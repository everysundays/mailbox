import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { generateVAPIDKeys } from "web-push"
import plistTemplate from "../launchd/co.everysundays.mailbox.watcher.plist?raw"
import { AGENTS_DIR, plistFile, startJob, stopJob } from "../scripts/launchd"
import { fillPlist } from "../scripts/plist"
import { WATCHER_FOLDER, WATCHER_LABEL } from "./config"
import { findKeys, saveKeys, saveSettings } from "./folder"
import { ownNetworkWorks } from "./network"

function keepOrMakeKeys() {
  if (!findKeys(WATCHER_FOLDER)) saveKeys(WATCHER_FOLDER, generateVAPIDKeys())
}

function renderPlist(node: string) {
  return fillPlist(plistTemplate, {
    NODE: node,
    FOLDER: WATCHER_FOLDER,
  })
}

export async function install(
  appAddress: string | undefined,
  node = process.execPath
) {
  if (!appAddress) throw new Error("the watcher needs the address of mailbox")
  if (!(await ownNetworkWorks()))
    throw new Error(
      "tailscale is not running here, the watcher was not started"
    )
  keepOrMakeKeys()
  saveSettings(WATCHER_FOLDER, { appAddress })
  mkdirSync(AGENTS_DIR, { recursive: true })
  writeFileSync(plistFile(WATCHER_LABEL), renderPlist(node))
  await stopJob(WATCHER_LABEL)
  await startJob(WATCHER_LABEL)
}

export async function uninstall() {
  await stopJob(WATCHER_LABEL)
  rmSync(plistFile(WATCHER_LABEL), { force: true })
  rmSync(WATCHER_FOLDER, { recursive: true, force: true })
}
