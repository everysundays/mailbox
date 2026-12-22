import { setTimeout as wait } from "node:timers/promises"
import { LONGEST_RUN_MS, WATCHER_FOLDER } from "./config"
import { loadKeys } from "./folder"
import { install, uninstall } from "./install"
import { ownNetworkWorks } from "./network"
import { createPushSender } from "./push"
import { watchOnce } from "./watch"

function log(line: string) {
  console.log(`${new Date().toISOString()} ${line}`)
}

function check() {
  setTimeout(() => process.exit(1), LONGEST_RUN_MS).unref()
  return watchOnce({
    folder: WATCHER_FOLDER,
    send: createPushSender(log),
    ownNetworkWorks,
    wait,
    now: Date.now,
    log,
  })
}

function handOverPublicKey() {
  process.stdout.write(loadKeys(WATCHER_FOLDER).publicKey)
}

const ACTIONS = new Map<string, (...details: Array<string>) => unknown>([
  ["check", check],
  ["install", install],
  ["uninstall", uninstall],
  ["public-key", handOverPublicKey],
])
const action = ACTIONS.get(process.argv[2] ?? "")
if (!action)
  throw new Error(
    "Use: watcher.mjs check | install <address> <node> | uninstall"
  )
await action(...process.argv.slice(3))
