import { execFileSync } from "node:child_process"
import os from "node:os"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { causeChain } from "../src/gmail/errors.ts"

export const SYNC_LABEL = "co.everysundays.mailbox.sync"
export const WEB_LABEL = "co.everysundays.mailbox.web"
export const AGENTS_DIR = path.join(os.homedir(), "Library", "LaunchAgents")
export const WAIT_MS = Number(process.env.MAILBOX_DEPLOY_WAIT_MS) || 60_000
export const PAUSE_MS = WAIT_MS / 120

const DOMAIN = `gui/${process.getuid?.() ?? ""}`
const NOT_FOUND_STATUS = 113
const NOT_FOUND_TEXT = /could not find service/i

interface CommandError {
  status?: number | null
  stderr?: string
}

export function plistFile(label: string) {
  return path.join(AGENTS_DIR, `${label}.plist`)
}

function launchctl(...args: Array<string>) {
  execFileSync("launchctl", args, {
    encoding: "utf8",
    stdio: ["ignore", "ignore", "pipe"],
  })
}

export function isLoaded(label: string) {
  try {
    launchctl("print", `${DOMAIN}/${label}`)
    return true
  } catch (cause) {
    const { status, stderr } = cause as CommandError
    if (status === NOT_FOUND_STATUS || NOT_FOUND_TEXT.test(stderr ?? ""))
      return false
    throw new Error(`cannot tell whether ${label} is running`, { cause })
  }
}

function bootout(label: string) {
  try {
    launchctl("bootout", `${DOMAIN}/${label}`)
    return undefined
  } catch (error) {
    return error
  }
}

export async function stopJob(label: string) {
  if (!isLoaded(label)) {
    console.log(`no running ${label} to stop`)
    return
  }
  const deadline = Date.now() + WAIT_MS
  const cause = bootout(label)
  while (isLoaded(label)) {
    if (Date.now() > deadline)
      throw new Error(`${label} did not stop within ${WAIT_MS} ms`, { cause })
    await sleep(PAUSE_MS)
  }
  console.log(`stopped ${label}`)
}

export async function startJob(label: string) {
  const deadline = Date.now() + WAIT_MS
  for (;;) {
    try {
      launchctl("bootstrap", DOMAIN, plistFile(label))
      console.log(`started ${label}`)
      return
    } catch (cause) {
      if (Date.now() > deadline)
        throw new Error(`${label} did not start within ${WAIT_MS} ms`, { cause })
      console.log(`trying to start ${label} again: ${causeChain(cause)}`)
      await sleep(PAUSE_MS)
    }
  }
}
