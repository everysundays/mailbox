import type { GmailApiFactory } from "@/gmail/accounts"
import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { googleAccountDeps } from "@/gmail/google"
import { movedAccounts, withStore } from "@/gmail/store"
import { listAccountIds, loadAccountFile } from "@/gmail/tokens"
import { PLAIN_INSIGHTS, createGmailSource } from "@/mail/gmail-source"
import type { MailSource } from "@/mail/source"
import { isCurrentInsight, kindOfInsight, readAllAccounts, readInsights, readSuggestions, toAiMail } from "./insights"
import { composeReply } from "./mail-ai"
import type { AiRunner } from "./runner"
import { claudeRunner } from "./runner"

export function createAiGmailSource(
  config: GmailConfig = readGmailConfig(),
  now: () => number = Date.now
): MailSource {
  const accountIds = listAccountIds(config.accountsDir)
  const insights = readAllAccounts(config.dataDir, accountIds, readInsights)
  const suggestions = readAllAccounts(config.dataDir, accountIds, readSuggestions)
  return createGmailSource(
    config,
    now,
    googleAccountDeps(config).apiFor,
    (message) => kindOfInsight(insights.get(message.id)),
    {
      askOf: (message) => insights.get(message.id)?.summary || PLAIN_INSIGHTS.askOf(message),
      actionOf: (message) => insights.get(message.id)?.action ?? "",
      suggestedFor: (senderId) => suggestions.get(senderId),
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
  mailId: string,
  gist: string,
  config: GmailConfig = readGmailConfig(),
  runner: AiRunner = claudeRunner(),
  apiFor: GmailApiFactory = googleAccountDeps(config).apiFor
) {
  const { accountId, message } = findMessage(config, mailId)
  const api = apiFor(loadAccountFile(config.accountsDir, accountId).tokens)
  return composeReply(runner, toAiMail(message, await api.getMessageBody(mailId)), gist)
}
