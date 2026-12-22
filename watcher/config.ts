import os from "node:os"
import path from "node:path"
import { positiveNumber } from "../src/gmail/config"

const SECOND = 1000

export const WATCHER_LABEL = "co.everysundays.mailbox.watcher"
export const WATCHER_FOLDER = path.join(
  os.homedir(),
  ".local",
  "share",
  "mailbox-watcher"
)
export const WATCHER_PROGRAM = "watcher.mjs"
export const HEALTH_PATH = "/api/health"
export const ASK_TIMEOUT_MS = 10 * SECOND
export const PUSH_TIMEOUT_MS = 15 * SECOND
export const RECHECK_MS = positiveNumber(
  process.env.MAILBOX_WATCHER_RECHECK_MS,
  60 * SECOND
)
export const LONGEST_RECHECK_MS = RECHECK_MS + 60 * SECOND
export const LONGEST_RUN_MS = 4 * 60 * SECOND
export const PUSH_CONTACT = "mailto:mailbox@example.com"
