import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeSync,
} from "node:fs"
import path from "node:path"
import { senderAddress } from "@/mail/gmail-source"
import type { AccountDeps } from "./accounts"
import { syncAccount } from "./accounts"
import { causeChain } from "./errors"
import { withStore } from "./store"
import { listAccountIds } from "./tokens"

const LOCK_FILE = "sync.lock"
const MS_PER_MINUTE = 60_000
const FILE_EXISTS = "EEXIST"
const NO_SUCH_PROCESS = "ESRCH"
const PROBE_SIGNAL = 0
const MISSING_FILE = "ENOENT"

export type RuleCounts = Record<string, number>

export interface AccountOutcome {
  accountId: string
  state: "synced" | "needs_login" | "failed"
  rules?: RuleCounts
}

export type RoundResult =
  | { state: "done"; accounts: AccountOutcome[] }
  | { state: "skipped"; reason: string }

export type RulesStep = (
  deps: AccountDeps,
  accountId: string
) => Promise<RuleCounts>

export interface ScheduleDeps extends AccountDeps {
  log?: (line: string) => void
  syncOne?: (deps: AccountDeps, accountId: string) => Promise<unknown>
  applyRules?: RulesStep
}

interface LockOwner {
  pid: number
  startedAt: number
}

export const applySenderRules: RulesStep = async (deps, accountId) =>
  withStore(deps.config.dataDir, accountId, (store) => {
    const rules = store.senderRules()
    const counts: RuleCounts = {}
    for (const message of store.messagesSince(0)) {
      const rule = rules.get(senderAddress(message.sender))
      if (!rule) continue
      counts[rule] = (counts[rule] ?? 0) + 1
    }
    store.setRuleCounts(counts)
    return counts
  })

export function lockPath(deps: AccountDeps) {
  return path.join(deps.config.dataDir, LOCK_FILE)
}

function readLockOwner(file: string): LockOwner | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as LockOwner
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === MISSING_FILE) return undefined
    if (error instanceof SyntaxError) return undefined
    throw new Error("Cannot read the sync lock file", { cause: error })
  }
}

function isAlive(pid: number) {
  try {
    process.kill(pid, PROBE_SIGNAL)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== NO_SUCH_PROCESS
  }
}

function staleReason(deps: AccountDeps, owner: LockOwner | undefined) {
  const now = (deps.now ?? Date.now)()
  if (!owner || !Number.isInteger(owner.pid)) return "unreadable lock"
  if (!isAlive(owner.pid)) return `lock owner ${owner.pid} is gone`
  if (now - owner.startedAt > deps.config.maxRoundMinutes * MS_PER_MINUTE)
    return `lock owner ${owner.pid} ran past the max round time`
  return undefined
}

function createLock(deps: AccountDeps) {
  const fd = openSync(lockPath(deps), "wx")
  const owner: LockOwner = {
    pid: process.pid,
    startedAt: (deps.now ?? Date.now)(),
  }
  writeSync(fd, JSON.stringify(owner))
  closeSync(fd)
}

function tryCreateLock(deps: AccountDeps) {
  try {
    createLock(deps)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === FILE_EXISTS) return false
    throw new Error("Cannot create the sync lock file", { cause: error })
  }
}

function takeFileLock(deps: ScheduleDeps): string | undefined {
  mkdirSync(deps.config.dataDir, { recursive: true })
  if (tryCreateLock(deps)) return undefined
  const owner = readLockOwner(lockPath(deps))
  const stale = staleReason(deps, owner)
  if (!stale) return `another round is running (pid ${owner?.pid})`
  ;(deps.log ?? console.log)(`taking over stale lock: ${stale}`)
  rmSync(lockPath(deps), { force: true })
  return tryCreateLock(deps) ? undefined : "lost the race for a stale lock"
}

export function releaseLock(deps: AccountDeps) {
  const owner = readLockOwner(lockPath(deps))
  if (owner?.pid !== process.pid) return
  rmSync(lockPath(deps), { force: true })
}

async function runAccount(
  deps: ScheduleDeps,
  accountId: string
): Promise<AccountOutcome> {
  const log = deps.log ?? console.log
  const syncOne = deps.syncOne ?? syncAccount
  const applyRules = deps.applyRules ?? applySenderRules
  try {
    const result = await syncOne(deps, accountId)
    if (result === undefined) {
      log(`account ${accountId}: needs login, skipped`)
      return { accountId, state: "needs_login" }
    }
    const rules = await applyRules(deps, accountId)
    log(`account ${accountId}: synced, rules ${JSON.stringify(rules)}`)
    return { accountId, state: "synced", rules }
  } catch (error) {
    log(`account ${accountId}: failed: ${causeChain(error)}`)
    return { accountId, state: "failed" }
  }
}

let roundRunning = false

function skipped(deps: ScheduleDeps, reason: string): RoundResult {
  ;(deps.log ?? console.log)(`round skipped: ${reason}`)
  return { state: "skipped", reason }
}

export async function runRound(deps: ScheduleDeps): Promise<RoundResult> {
  if (roundRunning) return skipped(deps, "a round is running in this process")
  roundRunning = true
  try {
    const blocked = takeFileLock(deps)
    if (blocked) return skipped(deps, blocked)
    try {
      const accounts: AccountOutcome[] = []
      for (const accountId of listAccountIds(deps.config.accountsDir)) {
        accounts.push(await runAccount(deps, accountId))
      }
      return { state: "done", accounts }
    } finally {
      releaseLock(deps)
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
