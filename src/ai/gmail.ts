import type { GmailApiFactory } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { googleAccountDeps } from "@/gmail/google"
import { movedAccounts, withStore } from "@/gmail/store"
import { listAccountIds, loadAccountFile } from "@/gmail/tokens"
import { UNKNOWN_KIND } from "@/mail/archive"
import { PLAIN_INSIGHTS, createGmailSource } from "@/mail/gmail-source"
import type { MailSource } from "@/mail/source"
import {
  isCurrentInsight,
  kindOfInsight,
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
  now: () => number = Date.now
): MailSource {
  const accountIds = listAccountIds(config.accountsDir)
  const insights = readAllAccounts(config.dataDir, accountIds, readInsights)
  const guesses = readAllAccounts(config.dataDir, accountIds, readGuesses)
  return createGmailSource(
    config,
    now,
    googleAccountDeps(config).apiFor,
    ({ id }) => (insights.has(id) ? kindOfInsight(insights.get(id)) : (guesses.get(id) ?? UNKNOWN_KIND)),
    {
      askOf: (message) => insights.get(message.id)?.summary || PLAIN_INSIGHTS.askOf(message),
      actionOf: (message) => insights.get(message.id)?.action ?? "",
      isCurrent: (messageId) => isCurrentInsight(insights.get(messageId)),
    }
  )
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
