import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeSync,
} from "node:fs"
import path from "node:path"
import type { ArchiveMail } from "@/mail/archive"
import { UNKNOWN_KIND, isGuarded } from "@/mail/archive"
import type { AccountDeps } from "./accounts"
import { fetchOlderMail, syncAccount } from "./accounts"
import type { CommandOutcome } from "./commands"
import { writeCommand } from "./commands"
import { causeChain, stopsAccount } from "./errors"
import { SENT_LABEL, TRASH_LABEL, onlySender, senderAddress } from "./message"
import { holdMail, saveMove } from "./moves"
import type { FetchLimits, Pace } from "./pace"
import { createPace, limitsUntil } from "./pace"
import type { AccountStore, CommandOrigin, StoredMessage } from "./store"
import { hasStore, withExistingStore } from "./store"
import type { SyncResult } from "./sync"
import { listAccountIds, loadAccountFile } from "./tokens"
import { rememberAllTrashed, saveTrashed, trashedOnce } from "./trashed"

const LOCK_FILE = "sync.lock"
const MS_PER_MINUTE = 60_000
const FILE_EXISTS = "EEXIST"
const NO_SUCH_PROCESS = "ESRCH"
const PROBE_SIGNAL = 0
const MISSING_FILE = "ENOENT"
const NEWS_SHARE = 0.25
const OLDER_MAIL_SHARE = 0.8

export interface RuleCounts {
  trashed: number
  kept: number
  failed: number
}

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

export type ReadingStep = (
  deps: AccountDeps,
  accountIds: string[],
  roundStartedAt: number
) => Promise<void>

export type KindOf = (message: StoredMessage) => string

export interface ScheduleDeps extends AccountDeps {
  log?: (line: string) => void
  syncOne?: (
    deps: AccountDeps,
    accountId: string,
    limits: FetchLimits
  ) => Promise<SyncResult | undefined>
  readStored?: ReadingStep
  retryUnsubscribes?: (deps: AccountDeps) => Promise<void>
  applyRules?: RulesStep
}

interface LockOwner {
  pid: number
  startedAt: number
}

export interface RulesOrder {
  orderedBy: CommandOrigin
  senderId?: string
}

const DROP_RULE = "drop"
const WORKER_ORDER: RulesOrder = { orderedBy: "worker" }

function repliedThreadsOf(messages: StoredMessage[]) {
  return new Set(
    messages
      .filter((message) => message.labels.includes(SENT_LABEL))
      .map((message) => message.threadId)
  )
}

function toGuardable(
  message: StoredMessage,
  kindOf: KindOf,
  repliedThreads: Set<string>
): ArchiveMail {
  return {
    id: message.id,
    senderId: senderAddress(message.sender),
    senderName: "",
    kind: kindOf(message),
    account: "",
    subject: "",
    unread: false,
    repliedTo: repliedThreads.has(message.threadId),
  }
}

function isDropped(rules: Map<string, string>, message: StoredMessage) {
  const sender = onlySender(message.sender)
  return sender !== undefined && rules.get(sender) === DROP_RULE
}

export function dropCandidates(
  store: AccountStore,
  kindOf: KindOf,
  senderId?: string
) {
  const rules = store.senderRules()
  const messages = store.messagesSince(0)
  const repliedThreads = repliedThreadsOf(messages)
  rememberAllTrashed(store, messages)
  const takenBack = trashedOnce(store)
  const gone = new Set(store.goneIds())
  return messages
    .filter(
      (message) =>
        !gone.has(message.id) &&
        !message.labels.includes(TRASH_LABEL) &&
        !message.labels.includes(SENT_LABEL) &&
        (senderId === undefined || onlySender(message.sender) === senderId) &&
        isDropped(rules, message)
    )
    .map((message) => ({
      message,
      guarded:
        takenBack.has(message.id) ||
        isGuarded(toGuardable(message, kindOf, repliedThreads)),
    }))
}

function stillDropped(store: AccountStore, id: string) {
  const message = store.messageById(id)
  if (!message || message.labels.includes(TRASH_LABEL)) return undefined
  if (trashedOnce(store).has(id)) return undefined
  if (store.goneIds().includes(id)) return undefined
  if (!isDropped(store.senderRules(), message)) return undefined
  return holdMail(store, message)
}

function logRuleTrash(
  store: AccountStore,
  deps: AccountDeps,
  accountId: string,
  outcome: Pick<CommandOutcome, "count" | "orderedBy" | "failure">
) {
  writeCommand(store, accountId, (deps.now ?? Date.now)(), {
    command: "rule-trash",
    ...outcome,
  })
}

export function senderRulesStep(
  kindOf: KindOf = () => UNKNOWN_KIND,
  log: (line: string) => void = console.log,
  { orderedBy, senderId }: RulesOrder = WORKER_ORDER
): RulesStep {
  return async (deps, accountId) => {
    const { tokens } = loadAccountFile(deps.config.accountsDir, accountId)
    const api = deps.apiFor(tokens)
    const counts: RuleCounts = { trashed: 0, kept: 0, failed: 0 }
    const candidates = withExistingStore(deps.config.dataDir, accountId, (store) =>
      dropCandidates(store, kindOf, senderId)
    )
    let lastFailure: unknown
    const refused = (id: string) => (cause: unknown) => {
      const error = new Error(
        `Cannot trash message ${id} of account ${accountId}`,
        { cause }
      )
      log(causeChain(error))
      withExistingStore(deps.config.dataDir, accountId, (store) =>
        logRuleTrash(store, deps, accountId, { count: 0, orderedBy, failure: error })
      )
      counts.failed += 1
      lastFailure = cause
      return undefined
    }
    for (const { message, guarded } of candidates) {
      if (stopsAccount(lastFailure)) break
      if (guarded) {
        counts.kept += 1
        continue
      }
      const threadLabels = await api
        .threadLabels(message.threadId)
        .catch(refused(message.id))
      if (!threadLabels) continue
      if (threadLabels.includes(SENT_LABEL)) {
        counts.kept += 1
        continue
      }
      const current = withExistingStore(deps.config.dataDir, accountId, (store) =>
        store.write(() => stillDropped(store, message.id))
      )
      if (!current) continue
      const moved = await api
        .trashMessage(message.id)
        .then(() => true, refused(message.id))
      if (!moved) continue
      const isFirst = withExistingStore(deps.config.dataDir, accountId, (store) =>
        store.write(() => {
          const saved = saveMove(store, { ...current, effect: "trash", save: saveTrashed })
          if (saved) logRuleTrash(store, deps, accountId, { count: 1, orderedBy })
          return saved
        })
      )
      if (isFirst) counts.trashed += 1
    }
    return counts
  }
}

export const applySenderRules: RulesStep = senderRulesStep()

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

interface FetchedAccount {
  accountId: string
  state: AccountOutcome["state"]
  complete: boolean
  pace: Pace
}

async function fetchAccount(
  deps: ScheduleDeps,
  accountId: string,
  shareMs: number,
  log: (line: string) => void
): Promise<FetchedAccount> {
  const now = deps.now ?? Date.now
  const pace = createPace(deps)
  const ended = (state: AccountOutcome["state"], complete = false) => ({
    accountId,
    state,
    complete,
    pace,
  })
  try {
    const limits = limitsUntil(pace, now() + shareMs, now)
    const result = await (deps.syncOne ?? syncAccount)(deps, accountId, limits)
    if (result === undefined) {
      log(`account ${accountId}: needs login, skipped`)
      return ended("needs_login")
    }
    log(`account ${accountId}: fetched ${result.fetched}`)
    if (result.passedOver)
      log(
        `account ${accountId}: ${result.passedOver} mails could not be fetched and are tried again next round, always-delete rules wait`
      )
    return ended("synced", !result.passedOver && !result.waiting)
  } catch (error) {
    log(`account ${accountId}: failed: ${causeChain(error)}`)
    return ended("failed")
  }
}

async function fetchRest(
  deps: ScheduleDeps,
  account: FetchedAccount,
  until: number,
  log: (line: string) => void
): Promise<FetchedAccount> {
  const { accountId, state, pace } = account
  if (state !== "synced" || !hasStore(deps.config.dataDir, accountId))
    return account
  try {
    const limits = limitsUntil(pace, until, deps.now)
    const { queueLeft, missing } = await fetchOlderMail(deps, accountId, limits)
    if (missing)
      log(
        `account ${accountId}: Gmail lists ${missing.listed} mails, fetched ${missing.fetched} older ones, ${missing.left} left`
      )
    if (queueLeft > 0)
      log(
        `account ${accountId}: ${queueLeft} changed mails wait to be fetched, always-delete rules wait`
      )
    return { ...account, complete: queueLeft === 0 }
  } catch (error) {
    log(`account ${accountId}: older mail waits: ${causeChain(error)}`)
    return { ...account, complete: false }
  }
}

async function applyAccountRules(
  deps: ScheduleDeps,
  { accountId, state, complete }: FetchedAccount,
  log: (line: string) => void
): Promise<AccountOutcome> {
  if (!complete) return { accountId, state }
  try {
    const rules = await (deps.applyRules ?? applySenderRules)(deps, accountId)
    log(`account ${accountId}: synced, rules ${JSON.stringify(rules)}`)
    return { accountId, state, rules }
  } catch (error) {
    log(`account ${accountId}: failed: ${causeChain(error)}`)
    return { accountId, state: "failed" }
  }
}

async function readFetched(
  deps: ScheduleDeps,
  fetched: FetchedAccount[],
  startedAt: number,
  log: (line: string) => void
) {
  const readable = fetched
    .filter(({ state }) => state !== "needs_login")
    .map(({ accountId }) => accountId)
  try {
    await deps.readStored?.(deps, readable, startedAt)
  } catch (error) {
    log(`stored mail not read: ${causeChain(error)}`)
  }
}

async function retryWaitingUnsubscribes(
  deps: ScheduleDeps,
  log: (line: string) => void
) {
  try {
    await deps.retryUnsubscribes?.(deps)
  } catch (error) {
    log(`dropped senders not unsubscribed: ${causeChain(error)}`)
  }
}

async function runAccounts(deps: ScheduleDeps): Promise<AccountOutcome[]> {
  const log = deps.log ?? console.log
  const startedAt = (deps.now ?? Date.now)()
  const accountIds = listAccountIds(deps.config.accountsDir)
  const shareMs = (intervalMs(deps) * NEWS_SHARE) / accountIds.length
  const fetched: FetchedAccount[] = []
  for (const accountId of accountIds) {
    fetched.push(await fetchAccount(deps, accountId, shareMs, log))
    recordHeartbeat(deps)
  }
  const olderMailUntil = startedAt + intervalMs(deps) * OLDER_MAIL_SHARE
  const [upToDate] = await Promise.all([
    Promise.all(
      fetched.map((account) => fetchRest(deps, account, olderMailUntil, log))
    ),
    readFetched(deps, fetched, startedAt, log),
  ])
  recordHeartbeat(deps)
  await retryWaitingUnsubscribes(deps, log)
  recordHeartbeat(deps)
  const outcomes: AccountOutcome[] = []
  for (const account of upToDate) {
    outcomes.push(await applyAccountRules(deps, account, log))
    recordHeartbeat(deps)
  }
  return outcomes
}

export function recordHeartbeat(deps: ScheduleDeps) {
  const { accountsDir, dataDir } = deps.config
  const at = (deps.now ?? Date.now)()
  for (const accountId of listAccountIds(accountsDir)) {
    try {
      if (!hasStore(dataDir, accountId)) continue
      withExistingStore(dataDir, accountId, (store) =>
        store.setHeartbeatAt(at)
      )
    } catch (error) {
      ;(deps.log ?? console.log)(
        `account ${accountId}: no heartbeat: ${causeChain(error)}`
      )
    }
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
      return { state: "done", accounts: await runAccounts(deps) }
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
