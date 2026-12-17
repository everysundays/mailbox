import { closeSync, mkdirSync, openSync, rmSync } from "node:fs"
import path from "node:path"
import type { AccountDeps } from "./accounts"
import { syncAccount } from "./accounts"
import { causeChain } from "./errors"
import { withStore } from "./store"
import { listAccountIds } from "./tokens"

const LOCK_FILE = "sync.lock"
const MS_PER_MINUTE = 60_000
const FILE_EXISTS = "EEXIST"

export type RuleCounts = Record<string, number>

export interface AccountOutcome {
  accountId: string
  state: "synced" | "needs_login" | "failed"
  rules?: RuleCounts
}

export type RoundResult =
  { state: "done"; accounts: AccountOutcome[] } | { state: "skipped" }

export interface ScheduleDeps extends AccountDeps {
  log?: (line: string) => void
  syncOne?: (deps: AccountDeps, accountId: string) => Promise<unknown>
  applyRules?: (deps: AccountDeps, accountId: string) => Promise<RuleCounts>
}

function senderOf(from: string) {
  const match = /<([^>]+)>/.exec(from)
  return (match ? match[1] : from).trim().toLowerCase()
}

export async function classifyBySenderRules(
  deps: AccountDeps,
  accountId: string
): Promise<RuleCounts> {
  return withStore(deps.config.dataDir, accountId, (store) => {
    const rules = store.senderRules()
    const counts: RuleCounts = {}
    for (const message of store.messagesSince(0)) {
      const rule = rules.get(senderOf(message.sender))
      if (!rule) continue
      counts[rule] = (counts[rule] ?? 0) + 1
    }
    return counts
  })
}

function lockPath(deps: AccountDeps) {
  return path.join(deps.config.dataDir, LOCK_FILE)
}

function takeFileLock(deps: AccountDeps) {
  mkdirSync(deps.config.dataDir, { recursive: true })
  try {
    closeSync(openSync(lockPath(deps), "wx"))
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === FILE_EXISTS) return false
    throw new Error("Cannot create the sync lock file", { cause: error })
  }
}

async function runAccount(
  deps: ScheduleDeps,
  accountId: string
): Promise<AccountOutcome> {
  const log = deps.log ?? console.log
  const syncOne = deps.syncOne ?? syncAccount
  const applyRules = deps.applyRules ?? classifyBySenderRules
  try {
    const result = await syncOne(deps, accountId)
    if (result === undefined) {
      log(`account ${accountId}: needs login, skipped`)
      return { accountId, state: "needs_login" }
    }
    const rules = await applyRules(deps, accountId)
    log(`account ${accountId}: synced`)
    return { accountId, state: "synced", rules }
  } catch (error) {
    log(`account ${accountId}: failed: ${causeChain(error)}`)
    return { accountId, state: "failed" }
  }
}

let roundRunning = false

export async function runRound(deps: ScheduleDeps): Promise<RoundResult> {
  if (roundRunning) return { state: "skipped" }
  roundRunning = true
  try {
    if (!takeFileLock(deps)) return { state: "skipped" }
    try {
      const accounts: AccountOutcome[] = []
      for (const accountId of listAccountIds(deps.config.accountsDir)) {
        accounts.push(await runAccount(deps, accountId))
      }
      return { state: "done", accounts }
    } finally {
      rmSync(lockPath(deps), { force: true })
    }
  } finally {
    roundRunning = false
  }
}

export function intervalMs(deps: AccountDeps) {
  return deps.config.syncIntervalMinutes * MS_PER_MINUTE
}

export function startSchedule(deps: ScheduleDeps) {
  const log = deps.log ?? console.log
  const tick = () =>
    runRound(deps).catch((error: unknown) =>
      log(`round failed: ${causeChain(error)}`)
    )
  void tick()
  const timer = setInterval(tick, intervalMs(deps))
  return () => clearInterval(timer)
}
