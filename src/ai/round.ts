import type { AccountDeps } from "@/gmail/accounts"
import { causeChain } from "@/gmail/errors"
import { senderAddress } from "@/gmail/message"
import type { KindOf, ReadingStep, RulesStep } from "@/gmail/schedule"
import { recordHeartbeat, senderRulesStep } from "@/gmail/schedule"
import type { AccountStore } from "@/gmail/store"
import { withExistingStore } from "@/gmail/store"
import { loadAccountFile } from "@/gmail/tokens"
import { UNKNOWN_KIND } from "@/mail/archive"
import { senderName } from "@/mail/gmail-source"
import type { Log } from "./calls"
import { countCalls, lateCheck, saveProgress, stopWhenLate } from "./calls"
import type { AiConfig } from "./config"
import {
  INSIGHT_VERSION,
  isCurrentInsight,
  kindOfInsight,
  readAllAccounts,
  readFailures,
  readInsights,
  readSuggestions,
  saveAiState,
  saveAttempt,
  saveInsight,
  saveSuggestion,
  toAiMail,
} from "./insights"
import { classify, suggestRule, summarize } from "./mail-ai"
import type { AiSender } from "./mail-ai"
import { saveFailedSort, sortOldMail } from "./old-mail"
import type { AiRunner } from "./runner"
import { inTurns, isLive, recentSince } from "./selection"

const READERS = 3

interface ReadingTask {
  accountId: string
  itemId: string
  title: string
  date: number
  failedAt: number
  run: (runner: AiRunner) => Promise<void>
}

interface AccountTasks {
  mails: Array<ReadingTask>
  senders: Array<ReadingTask>
  unread: number
}

interface Attempt<T> {
  item: T
  failedAt: number
}

function newAndFailedInTurns<T>(
  attempts: Array<Attempt<T>>
): Array<Attempt<T>> {
  return inTurns([
    attempts.filter(({ failedAt }) => failedAt === 0),
    attempts
      .filter(({ failedAt }) => failedAt > 0)
      .sort((a, b) => a.failedAt - b.failedAt),
  ])
}

function attemptsOf<T extends { id: string }>(
  store: AccountStore,
  items: Array<T>
): Array<Attempt<T>> {
  const failures = readFailures(store)
  return items.map((item) => ({ item, failedAt: failures.get(item.id) ?? 0 }))
}

function recentMail(store: AccountStore, since: number) {
  const gone = new Set(store.goneIds())
  return store.messagesSince(since).filter(({ id }) => !gone.has(id))
}

function unreadMail(store: AccountStore, since: number) {
  const read = readInsights(store)
  const unread = recentMail(store, since).filter(
    (message) => isLive(message) && !isCurrentInsight(read.get(message.id))
  )
  return newAndFailedInTurns(attemptsOf(store, unread))
}

interface DatedSender extends AiSender {
  date: number
}

function unsuggestedSenders(store: AccountStore, since: number) {
  const ruled = store.senderRules()
  const suggested = readSuggestions(store)
  const senders = new Map<string, DatedSender>()
  recentMail(store, since)
    .filter((message) => message.listUnsubscribe)
    .forEach((message) => {
      const id = senderAddress(message.sender)
      if (ruled.has(id) || suggested.has(id)) return
      const sender = senders.get(id) ?? {
        id,
        name: senderName(message.sender),
        subjects: [],
        date: message.date,
      }
      senders.set(id, {
        ...sender,
        subjects: [...sender.subjects, message.subject],
      })
    })
  return newAndFailedInTurns(attemptsOf(store, [...senders.values()]))
}

function mailTasks(
  deps: AccountDeps,
  accountId: string,
  store: AccountStore,
  limit: number
) {
  const { accountsDir, dataDir } = deps.config
  const unread = unreadMail(store, recentSince(deps))
  if (unread.length === 0) return { mails: [], unread: 0 }
  const api = deps.apiFor(loadAccountFile(accountsDir, accountId).tokens)
  const mails = unread.slice(0, limit).map(({ item: message, failedAt }) => ({
    accountId,
    itemId: message.id,
    title: `AI could not read message ${message.id} of account ${accountId}`,
    date: message.date,
    failedAt,
    run: async (runner: AiRunner) => {
      withExistingStore(dataDir, accountId, () => undefined)
      const mail = toAiMail(message, await api.getMessageBody(message.id))
      const insight = {
        summary: await summarize(runner, mail),
        ...(await classify(runner, mail)),
        version: INSIGHT_VERSION,
      }
      withExistingStore(dataDir, accountId, (open) =>
        saveInsight(open, message.id, insight)
      )
    },
  }))
  return { mails, unread: unread.length }
}

function senderTasks(
  deps: AccountDeps,
  accountId: string,
  store: AccountStore,
  limit: number
): Array<ReadingTask> {
  const { dataDir } = deps.config
  return unsuggestedSenders(store, recentSince(deps))
    .slice(0, limit)
    .map(({ item: { date, ...sender }, failedAt }) => ({
      accountId,
      itemId: sender.id,
      title: `AI could not suggest a rule for sender ${sender.id} of account ${accountId}`,
      date,
      failedAt,
      run: async (runner) => {
        const rule = await suggestRule(runner, sender)
        withExistingStore(dataDir, accountId, (open) =>
          saveSuggestion(open, sender.id, rule)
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

function accountTasks(
  deps: AccountDeps,
  accountId: string,
  limit: number,
  log: Log
): AccountTasks {
  try {
    return withExistingStore(deps.config.dataDir, accountId, (store) => ({
      ...mailTasks(deps, accountId, store, limit),
      senders: senderTasks(deps, accountId, store, limit),
    }))
  } catch (error) {
    log(`account ${accountId}: stored mail not read: ${causeChain(error)}`)
    return { mails: [], senders: [], unread: 0 }
  }
}

function newestAndLongestFailed(tasks: Array<ReadingTask>) {
  const newestFirst = [...tasks].sort((a, b) => b.date - a.date)
  return newAndFailedInTurns(
    newestFirst.map((item) => ({ item, failedAt: item.failedAt }))
  ).map(({ item }) => item)
}

function whileConnected(
  runner: AiRunner,
  dataDir: string,
  accountId: string
): AiRunner {
  return async (prompt) => {
    withExistingStore(dataDir, accountId, () => undefined)
    return runner(prompt)
  }
}

async function readNewMail(
  runner: AiRunner,
  deps: AccountDeps,
  accountIds: Array<string>,
  config: AiConfig,
  isLate: () => boolean,
  log: Log
) {
  const now = deps.now ?? Date.now
  const accounts = new Map(
    accountIds.map((accountId) => [accountId, countCalls(runner)])
  )
  const found = accountIds.map((accountId) =>
    accountTasks(deps, accountId, config.mailsPerRound, log)
  )
  const mails = newestAndLongestFailed(found.flatMap((account) => account.mails))
  const senders = newestAndLongestFailed(
    found.flatMap((account) => account.senders)
  )
  const waiting = [...mails, ...senders]
  if (waiting.length === 0) return false
  log(`AI starts: ${waiting.length} mails and senders`)
  const unread = found.reduce((sum, account) => sum + account.unread, 0)
  const read = new Set<ReadingTask>()

  const runTask = async (task: ReadingTask) => {
    const { accountId, itemId, title } = task
    const { counted } = accounts.get(accountId) ?? countCalls(runner)
    const { late, punctual } = stopWhenLate(
      whileConnected(counted, deps.config.dataDir, accountId),
      isLate
    )
    const failure = await task
      .run(punctual)
      .catch((cause: unknown) => new Error(title, { cause }))
    if (late.refused) return false
    if (failure) log(causeChain(failure))
    else read.add(task)
    saveProgress(
      deps,
      accountId,
      (store) => saveAttempt(store, itemId, now(), failure !== undefined),
      log
    )
    recordHeartbeat({ ...deps, log })
    return true
  }

  let ended = 0
  const readOneByOne = async () => {
    while (waiting.length > 0 && !isLate()) {
      const [task] = waiting.splice(0, 1)
      if (await runTask(task)) ended += 1
    }
  }
  const planned = waiting.length
  await Promise.all(Array.from({ length: READERS }, readOneByOne))
  if (ended < planned)
    log(`AI stops near the next round: ${planned - ended} wait for it`)
  const readMails = mails.filter((task) => read.has(task)).length
  log(`AI read ${readMails} new mails, ${unread - readMails} left`)
  for (const [accountId, { calls }] of accounts) {
    if (calls.answered + calls.failed === 0) continue
    const state = calls.answered === 0 ? "failing" : "ok"
    saveProgress(deps, accountId, (store) => saveAiState(store, state), log)
  }
  return [...accounts.values()].some(({ calls }) => calls.answered > 0)
}

export function aiReadingStep(
  runner: AiRunner,
  config: AiConfig,
  log: Log,
  sortRunner: AiRunner = runner
): ReadingStep {
  return async (deps, accountIds, roundStartedAt) => {
    const isLate = lateCheck(deps, config, roundStartedAt)
    const [readerAnswered, { calls, unanswered }] = await Promise.all([
      readNewMail(runner, deps, accountIds, config, isLate, log),
      sortOldMail(sortRunner, deps, accountIds, config, isLate, log),
    ])
    if (readerAnswered || calls.answered > 0)
      saveFailedSort(deps, unanswered, log)
  }
}

export function aiRulesStep(log: Log): RulesStep {
  return async (deps, accountId) => {
    const kindOf = storedKindOf(deps.config.dataDir, [accountId])
    return senderRulesStep(kindOf, log)(deps, accountId)
  }
}
