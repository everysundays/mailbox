import type { AccountDeps } from "@/gmail/accounts"
import { causeChain } from "@/gmail/errors"
import { SENT_LABEL, TRASH_LABEL, senderAddress } from "@/gmail/message"
import type { KindOf, ReadingStep, RulesStep } from "@/gmail/schedule"
import { intervalMs, recordHeartbeat, senderRulesStep } from "@/gmail/schedule"
import type { AccountStore, StoredMessage } from "@/gmail/store"
import { hasStore, withExistingStore } from "@/gmail/store"
import { loadAccountFile } from "@/gmail/tokens"
import { UNKNOWN_KIND } from "@/mail/archive"
import { DAY_MS, senderName } from "@/mail/gmail-source"
import type { AiConfig } from "./config"
import {
  INSIGHT_VERSION,
  isCurrentInsight,
  kindOfInsight,
  readAllAccounts,
  readFailures,
  readInsights,
  readLastTurn,
  readSuggestions,
  saveAiState,
  saveInsight,
  saveSuggestion,
  saveTurn,
  toAiMail,
} from "./insights"
import { classify, suggestRule, summarize } from "./mail-ai"
import type { AiSender } from "./mail-ai"
import type { AiRunner } from "./runner"

const ROUND_END_MS = 60_000

type Log = (line: string) => void

interface ReadingTask {
  accountId: string
  itemId: string
  title: string
  run: () => Promise<void>
}

function isLive(message: StoredMessage) {
  return (
    !message.labels.includes(TRASH_LABEL) &&
    !message.labels.includes(SENT_LABEL)
  )
}

function recentSince(deps: AccountDeps) {
  return (deps.now ?? Date.now)() - deps.config.recentDays * DAY_MS
}

function inTurns<T>(queues: Array<Array<T>>): Array<T> {
  const turns = Math.max(0, ...queues.map((queue) => queue.length))
  return Array.from({ length: turns }).flatMap((_, turn) =>
    queues.flatMap((queue) => queue.slice(turn, turn + 1))
  )
}

function newAndFailedInTurns<T extends { id: string }>(
  store: AccountStore,
  items: Array<T>
) {
  const failures = readFailures(store)
  const failedAt = ({ id }: T) => failures.get(id) ?? 0
  return inTurns([
    items.filter((item) => !failures.has(item.id)),
    items
      .filter((item) => failures.has(item.id))
      .sort((a, b) => failedAt(a) - failedAt(b)),
  ])
}

function recentMail(store: AccountStore, since: number) {
  const gone = new Set(store.goneIds())
  return store.messagesSince(since).filter(({ id }) => !gone.has(id))
}

function unreadMail(store: AccountStore, since: number, limit: number) {
  const read = readInsights(store)
  const unread = recentMail(store, since).filter(
    (message) => isLive(message) && !isCurrentInsight(read.get(message.id))
  )
  return newAndFailedInTurns(store, unread).slice(0, limit)
}

function unsuggestedSenders(
  store: AccountStore,
  since: number,
  limit: number
): Array<AiSender> {
  const ruled = store.senderRules()
  const suggested = readSuggestions(store)
  const senders = new Map<string, AiSender>()
  recentMail(store, since)
    .filter((message) => message.listUnsubscribe)
    .forEach((message) => {
      const id = senderAddress(message.sender)
      if (ruled.has(id) || suggested.has(id)) return
      const sender = senders.get(id) ?? {
        id,
        name: senderName(message.sender),
        subjects: [],
      }
      senders.set(id, {
        ...sender,
        subjects: [...sender.subjects, message.subject],
      })
    })
  return newAndFailedInTurns(store, [...senders.values()]).slice(0, limit)
}

function mailTasks(
  runner: AiRunner,
  deps: AccountDeps,
  accountId: string,
  limit: number
): Array<ReadingTask> {
  const { accountsDir, dataDir } = deps.config
  const mails = withExistingStore(dataDir, accountId, (store) =>
    unreadMail(store, recentSince(deps), limit)
  )
  if (mails.length === 0) return []
  const api = deps.apiFor(loadAccountFile(accountsDir, accountId).tokens)
  return mails.map((message) => ({
    accountId,
    itemId: message.id,
    title: `AI could not read message ${message.id} of account ${accountId}`,
    run: async () => {
      withExistingStore(dataDir, accountId, () => undefined)
      const mail = toAiMail(message, await api.getMessageBody(message.id))
      const insight = {
        summary: await summarize(runner, mail),
        ...(await classify(runner, mail)),
        version: INSIGHT_VERSION,
      }
      withExistingStore(dataDir, accountId, (store) =>
        saveInsight(store, message.id, insight)
      )
    },
  }))
}

function senderTasks(
  runner: AiRunner,
  deps: AccountDeps,
  accountId: string,
  limit: number
): Array<ReadingTask> {
  const { dataDir } = deps.config
  const senders = withExistingStore(dataDir, accountId, (store) =>
    unsuggestedSenders(store, recentSince(deps), limit)
  )
  return senders.map((sender) => ({
    accountId,
    itemId: sender.id,
    title: `AI could not suggest a rule for sender ${sender.id} of account ${accountId}`,
    run: async () => {
      withExistingStore(dataDir, accountId, () => undefined)
      const rule = await suggestRule(runner, sender)
      withExistingStore(dataDir, accountId, (store) =>
        saveSuggestion(store, sender.id, rule)
      )
    },
  }))
}

export function storedKindOf(
  dataDir: string,
  accountIds: Array<string>
): KindOf {
  const insights = readAllAccounts(dataDir, accountIds, readInsights)
  return (message) => {
    const insight = insights.get(message.id)
    return isCurrentInsight(insight) ? kindOfInsight(insight) : UNKNOWN_KIND
  }
}

function countCalls(runner: AiRunner) {
  const calls = { answered: 0, failed: 0 }
  const counted: AiRunner = async (prompt) => {
    try {
      const text = await runner(prompt)
      calls.answered += 1
      return text
    } catch (error) {
      calls.failed += 1
      throw error
    }
  }
  return { calls, counted }
}

function accountTasks(
  runner: AiRunner,
  deps: AccountDeps,
  accountId: string,
  limit: number,
  log: Log
) {
  try {
    return {
      lastTurn: withExistingStore(deps.config.dataDir, accountId, readLastTurn),
      queues: [
        mailTasks(runner, deps, accountId, limit),
        senderTasks(runner, deps, accountId, limit),
      ],
    }
  } catch (error) {
    log(`account ${accountId}: stored mail not read: ${causeChain(error)}`)
    return { lastTurn: 0, queues: [] }
  }
}

function lastCallAt(
  deps: AccountDeps,
  config: AiConfig,
  roundStartedAt: number
) {
  const interval = intervalMs(deps)
  return (
    roundStartedAt +
    Math.max(interval / 2, interval - config.timeoutMs - ROUND_END_MS)
  )
}

function stopWhenLate(
  runner: AiRunner,
  isLate: () => boolean,
  late: { refused: boolean }
): AiRunner {
  return async (prompt) => {
    late.refused = isLate()
    if (late.refused) throw new Error("the round is near its end")
    return runner(prompt)
  }
}

function saveProgress(
  deps: AccountDeps,
  accountId: string,
  save: (store: AccountStore) => void,
  log: Log
) {
  const { dataDir } = deps.config
  try {
    if (hasStore(dataDir, accountId))
      withExistingStore(dataDir, accountId, save)
  } catch (error) {
    log(`account ${accountId}: AI progress not saved: ${causeChain(error)}`)
  }
}

export function aiReadingStep(
  runner: AiRunner,
  config: AiConfig,
  log: Log
): ReadingStep {
  return async (deps, accountIds, roundStartedAt) => {
    const now = deps.now ?? Date.now
    const stopAt = lastCallAt(deps, config, roundStartedAt)
    const isLate = () => now() >= stopAt
    const late = { refused: false }
    const accounts = accountIds.map((accountId) => ({
      accountId,
      ...countCalls(runner),
    }))
    const queues = accounts
      .map(({ accountId, counted }) =>
        accountTasks(
          stopWhenLate(counted, isLate, late),
          deps,
          accountId,
          config.mailsPerRound,
          log
        )
      )
      .sort((a, b) => a.lastTurn - b.lastTurn)
      .flatMap((account) => account.queues)
    const tasks = inTurns(queues)
    if (tasks.length === 0) return
    log(`AI starts: ${tasks.length} mails and senders`)
    let ended = 0
    for (const { accountId, itemId, title, run } of tasks) {
      if (isLate()) break
      const failure = await run().catch(
        (cause: unknown) => new Error(title, { cause })
      )
      if (late.refused) break
      if (failure) log(causeChain(failure))
      saveProgress(
        deps,
        accountId,
        (store) => saveTurn(store, itemId, now(), failure !== undefined),
        log
      )
      ended += 1
      recordHeartbeat({ ...deps, log })
    }
    if (ended < tasks.length)
      log(`AI stops near the next round: ${tasks.length - ended} wait for it`)
    for (const { accountId, calls } of accounts) {
      if (calls.answered + calls.failed === 0) continue
      const state = calls.answered === 0 ? "failing" : "ok"
      saveProgress(deps, accountId, (store) => saveAiState(store, state), log)
    }
  }
}

export function aiRulesStep(log: Log): RulesStep {
  return async (deps, accountId) => {
    const kindOf = storedKindOf(deps.config.dataDir, [accountId])
    return senderRulesStep(kindOf, log)(deps, accountId)
  }
}
