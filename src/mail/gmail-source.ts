import type { GmailConfig } from "@/gmail/config"
import { readGmailConfig } from "@/gmail/config"
import { accountStatus } from "@/gmail/status"
import type { StoredMessage } from "@/gmail/store"
import { withStore } from "@/gmail/store"
import { listAccountIds, loadAccountFile } from "@/gmail/tokens"
import { shortenAsk } from "@/mail/text"
import type {
  Account,
  MailSource,
  NewSender,
  PersonMail,
  SenderRule,
  SenderRuleChoice,
} from "@/mail/source"

const DAY_MS = 24 * 60 * 60 * 1000
const CONNECT_PATH = "/api/accounts/connect"
const INBOX_LABEL = "INBOX"
const CATEGORY_PREFIX = "CATEGORY_"
const PERSONAL_CATEGORY = "CATEGORY_PERSONAL"
const GMAIL_MESSAGE_URL = "https://mail.google.com/mail/#all/"
const ADDRESS_IN_ANGLES = /<([^>]+)>/
const QUOTES = /^"|"$/g

export const SENDING_NOT_IN_THIS_CARD =
  "Sending replies through Gmail is not built yet: it belongs to the commands card"

interface AccountMail {
  accountId: string
  address: string
  message: StoredMessage
}

export function senderAddress(from: string) {
  const match = ADDRESS_IN_ANGLES.exec(from)
  return (match ? match[1] : from).trim().toLowerCase()
}

export function senderName(from: string) {
  const angle = from.indexOf("<")
  const name = angle > 0 ? from.slice(0, angle).trim().replace(QUOTES, "") : ""
  return name || senderAddress(from)
}

function isInbox(message: StoredMessage) {
  return message.labels.includes(INBOX_LABEL)
}

function isPersonal(message: StoredMessage) {
  if (message.listUnsubscribe) return false
  const categories = message.labels.filter((label) =>
    label.startsWith(CATEGORY_PREFIX)
  )
  return categories.length === 0 || categories.includes(PERSONAL_CATEGORY)
}

export function createGmailSource(
  config: GmailConfig = readGmailConfig(),
  now: () => number = Date.now
): MailSource {
  const accountIds = () => listAccountIds(config.accountsDir)
  const addressOf = (accountId: string) =>
    loadAccountFile(config.accountsDir, accountId).emailAddress
  const recentSince = () => now() - config.recentDays * DAY_MS

  const allMail = (): Array<AccountMail> =>
    accountIds().flatMap((accountId) => {
      const address = addressOf(accountId)
      return withStore(config.dataDir, accountId, (store) =>
        store
          .messagesSince(0)
          .map((message) => ({ accountId, address, message }))
      )
    })

  const rules = () =>
    new Map(
      accountIds().flatMap((accountId) =>
        withStore(config.dataDir, accountId, (store) => [
          ...store.senderRules(),
        ])
      )
    )

  const recentMail = () =>
    allMail().filter((mail) => mail.message.date >= recentSince())

  const toAccount = (accountId: string): Account => {
    const status = accountStatus(config, accountId, now())
    const account: Account = {
      address: addressOf(accountId),
      state: status.state,
      reason: status.reason,
    }
    return status.state === "needs_login"
      ? { ...account, loginUrl: CONNECT_PATH }
      : account
  }

  const toPerson = ({ address, message }: AccountMail): PersonMail => ({
    id: message.id,
    from: senderName(message.sender),
    relation: "",
    account: address,
    ask: shortenAsk(message.snippet || message.subject),
    draft: "",
    gmailUrl: `${GMAIL_MESSAGE_URL}${message.threadId}`,
  })

  const newSenders = (): Array<NewSender> => {
    const known = rules()
    const groups = new Map<string, Array<StoredMessage>>()
    recentMail()
      .map((mail) => mail.message)
      .filter((message) => message.listUnsubscribe)
      .forEach((message) => {
        const id = senderAddress(message.sender)
        if (known.has(id)) return
        groups.set(id, [...(groups.get(id) ?? []), message])
      })
    return [...groups].map(([id, messages]) => {
      const newest = messages.reduce((a, b) => (b.date > a.date ? b : a))
      return {
        id,
        name: senderName(newest.sender),
        count: messages.length,
        kind: "",
        lastSubject: newest.subject,
      }
    })
  }

  const countByRule = (rule: SenderRule) => {
    const known = rules()
    return recentMail().filter(
      (mail) => known.get(senderAddress(mail.message.sender)) === rule
    ).length
  }

  const saveSenderRules = async (choices: Array<SenderRuleChoice>) => {
    accountIds().forEach((accountId) =>
      withStore(config.dataDir, accountId, (store) =>
        choices.forEach((choice) =>
          store.setSenderRule(choice.senderId, choice.rule)
        )
      )
    )
  }

  return {
    accounts: async () => accountIds().map(toAccount),
    peopleMails: async () =>
      recentMail()
        .filter((mail) => isInbox(mail.message) && isPersonal(mail.message))
        .map(toPerson),
    financeSummary: async () => ({ actions: [], filed: 0, byKind: [] }),
    newSenders: async () => newSenders(),
    autoHandled: async () => ({
      deleted: countByRule("drop"),
      kept: countByRule("keep"),
    }),
    archiveBacklog: async () =>
      allMail().filter(
        (mail) => isInbox(mail.message) && mail.message.date < recentSince()
      ).length,
    saveSenderRules,
    sendReply: async () => {
      throw new Error(SENDING_NOT_IN_THIS_CARD)
    },
  }
}
