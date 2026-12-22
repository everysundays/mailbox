import type { AccountDeps } from "@/gmail/accounts"
import { causeChain } from "@/gmail/errors"
import { SENT_LABEL, TRASH_LABEL, senderAddress } from "@/gmail/message"
import type { KindOf, ReadingStep, RulesStep } from "@/gmail/schedule"
import { recordHeartbeat, senderRulesStep } from "@/gmail/schedule"
import type { AccountStore, StoredMessage } from "@/gmail/store"
import { withExistingStore } from "@/gmail/store"
import { loadAccountFile } from "@/gmail/tokens"
import { UNKNOWN_KIND } from "@/mail/archive"
import { DAY_MS, senderName } from "@/mail/gmail-source"
import type { AiConfig } from "./config"
import {
  INSIGHT_VERSION,
  isCurrentInsight,
  kindOfInsight,
  readAllAccounts,
  readInsights,
  readSuggestions,
  saveAiState,
  saveInsight,
  saveSuggestion,
  toAiMail,
} from "./insights"
import { classify, suggestRule, summarize } from "./mail-ai"
import type { AiSender } from "./mail-ai"
import type { AiRunner } from "./runner"

type Log = (line: string) => void

function isLive(message: StoredMessage) {
  return (
    !message.labels.includes(TRASH_LABEL) &&
    !message.labels.includes(SENT_LABEL)
  )
}

function recentSince(deps: AccountDeps) {
  return (deps.now ?? Date.now)() - deps.config.recentDays * DAY_MS
}

function unreadMail(store: AccountStore, since: number, limit: number) {
  const read = readInsights(store)
  return store
    .messagesSince(since)
    .filter(
      (message) => isLive(message) && !isCurrentInsight(read.get(message.id))
    )
    .slice(0, limit)
}

function unsuggestedSenders(
  store: AccountStore,
  since: number,
  limit: number
): Array<AiSender> {
  const ruled = store.senderRules()
  const suggested = readSuggestions(store)
  const senders = new Map<string, AiSender>()
  store
    .messagesSince(since)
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
  return [...senders.values()].slice(0, limit)
}

async function eachSafely<T>(
  items: Array<T>,
  work: (item: T) => Promise<void>,
  describe: (item: T) => string,
  log: Log,
  beat: () => void
) {
  for (const item of items) {
    try {
      await work(item)
    } catch (cause) {
      log(causeChain(new Error(describe(item), { cause })))
    }
    beat()
  }
}

export async function readNewMail(
  runner: AiRunner,
  deps: AccountDeps,
  accountId: string,
  limit: number,
  log: Log
) {
  const { dataDir } = deps.config
  const mails = withExistingStore(dataDir, accountId, (store) =>
    unreadMail(store, recentSince(deps), limit)
  )
  if (mails.length === 0) return
  const api = deps.apiFor(
    loadAccountFile(deps.config.accountsDir, accountId).tokens
  )
  await eachSafely(
    mails,
    async (message) => {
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
    (message) =>
      `AI could not read message ${message.id} of account ${accountId}`,
    log,
    () => recordHeartbeat({ ...deps, log })
  )
}

export async function suggestNewSenderRules(
  runner: AiRunner,
  deps: AccountDeps,
  accountId: string,
  limit: number,
  log: Log
) {
  const { dataDir } = deps.config
  const senders = withExistingStore(dataDir, accountId, (store) =>
    unsuggestedSenders(store, recentSince(deps), limit)
  )
  await eachSafely(
    senders,
    async (sender) => {
      const rule = await suggestRule(runner, sender)
      withExistingStore(dataDir, accountId, (store) =>
        saveSuggestion(store, sender.id, rule)
      )
    },
    (sender) =>
      `AI could not suggest a rule for sender ${sender.id} of account ${accountId}`,
    log,
    () => recordHeartbeat({ ...deps, log })
  )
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

export function aiReadingStep(
  runner: AiRunner,
  config: AiConfig,
  log: Log
): ReadingStep {
  return async (deps, accountId) => {
    const { calls, counted } = countCalls(runner)
    await readNewMail(counted, deps, accountId, config.mailsPerRound, log)
    await suggestNewSenderRules(
      counted,
      deps,
      accountId,
      config.mailsPerRound,
      log
    )
    if (calls.answered + calls.failed > 0)
      withExistingStore(deps.config.dataDir, accountId, (store) =>
        saveAiState(store, calls.answered === 0 ? "failing" : "ok")
      )
  }
}

export function aiRulesStep(
  runner: AiRunner,
  config: AiConfig,
  log: Log
): RulesStep {
  const readStored = aiReadingStep(runner, config, log)
  return async (deps, accountId) => {
    await readStored(deps, accountId)
    const kindOf = storedKindOf(deps.config.dataDir, [accountId])
    return senderRulesStep(kindOf, log)(deps, accountId)
  }
}
