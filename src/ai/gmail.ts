import type { AccountDeps, GmailApiFactory } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { googleAccountDeps } from "@/gmail/google"
import { movedAccounts, withStore } from "@/gmail/store"
import { listAccountIds, loadAccountFile } from "@/gmail/tokens"
import { PLAIN_INSIGHTS, createGmailSource } from "@/mail/gmail-source"
import type { GmailSource } from "@/mail/gmail-source"
import { unsubscribedCount } from "@/unsubscribe/model"
import type { OneClickPost } from "@/unsubscribe/one-click-error"
import type { Log } from "./calls"
import {
  isCurrentInsight,
  kindReader,
  mayTrashByKind,
  readAllAccounts,
  readGuesses,
  readInsights,
  toAiMail,
} from "./insights"
import { composeReply } from "./mail-ai"
import type { ComposeRequest } from "./remote"
import type { AiRunner } from "./runner"
import { claudeRunner } from "./runner"

export function createAiGmailSource(
  config: GmailConfig = readGmailConfig(),
  now: () => number = Date.now,
  post?: OneClickPost
): GmailSource {
  const accountIds = listAccountIds(config.accountsDir)
  const insights = readAllAccounts(config.dataDir, accountIds, readInsights)
  const guesses = readAllAccounts(config.dataDir, accountIds, readGuesses)
  return createGmailSource(
    config,
    now,
    googleAccountDeps(config).apiFor,
    kindReader(insights, guesses),
    {
      askOf: (message) => insights.get(message.id)?.summary || PLAIN_INSIGHTS.askOf(message),
      actionOf: (message) => insights.get(message.id)?.action ?? "",
      isCurrent: (messageId) => isCurrentInsight(insights.get(messageId)),
      mayTrashByKind: (message) => mayTrashByKind(insights.get(message.id), message),
    },
    post
  )
}

export function aiUnsubscribeStep(log: Log, post?: OneClickPost) {
  return async ({ config, now }: AccountDeps) => {
    const outcomes = await createAiGmailSource(config, now, post).retryUnsubscribes()
    if (outcomes.length === 0) return
    log(`dropped senders: ${unsubscribedCount(outcomes)} of ${outcomes.length} mailboxes unsubscribed after the AI read their mail`)
  }
}

function findMessage(config: GmailConfig, mailId: string) {
  for (const accountId of movedAccounts(config.dataDir, listAccountIds(config.accountsDir))) {
    const message = withStore(config.dataDir, accountId, (store) => store.messageById(mailId))
    if (message) return { accountId, message }
  }
  throw new Error(`mail ${mailId} is not in any connected account`)
}

export async function composeStoredReply(
  { mailId, gist, previous }: ComposeRequest,
  config: GmailConfig = readGmailConfig(),
  runner: AiRunner = claudeRunner(),
  apiFor: GmailApiFactory = googleAccountDeps(config).apiFor
) {
  const { accountId, message } = findMessage(config, mailId)
  const api = apiFor(loadAccountFile(config.accountsDir, accountId).tokens)
  return composeReply(runner, toAiMail(message, await api.getMessageBody(mailId)), gist, previous)
}
