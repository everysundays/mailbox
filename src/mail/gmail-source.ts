import { appPath } from "@/base-path"
import type { GmailApiFactory } from "@/gmail/accounts"
import { removeAccountFiles } from "@/gmail/accounts"
import { answeredCheck } from "@/gmail/answered"
import type { GmailConfig } from "@/gmail/config"
import type { Command } from "@/gmail/commands"
import { recordCommand } from "@/gmail/commands"
import { googleAccountDeps } from "@/gmail/google"
import { INBOX_LABEL, SENT_LABEL, TRASH_LABEL, UNREAD_LABEL, senderAddress } from "@/gmail/message"
import { sendReply } from "@/gmail/reply"
import {
  ALWAYS_DROP,
  UNKNOWN_KIND,
  isGovernmentAddress,
  isGuarded,
  restorableIds,
  summarizeArchive,
  trashableIds,
} from "@/mail/archive"
import type { ArchiveMail, TrashBatch, TrashOptions } from "@/mail/archive"
import { readGmailConfig } from "@/gmail/config"
import { accountStatus } from "@/gmail/status"
import { rememberReturnDay, returnDays } from "@/gmail/snoozed"
import type { AccountStore, StoredMessage } from "@/gmail/store"
import {
  movedAccounts,
  saveSenderRules as storeRules,
  senderRules,
  withExistingStore,
  withStore,
} from "@/gmail/store"
import { listAccountIds, loadAccountFile } from "@/gmail/tokens"
import { saveTrashed } from "@/gmail/trashed"
import { shortenAsk } from "@/mail/text"
import { FINANCE_KINDS, findFinanceDocuments, isFinanceKind } from "@/mail/finance"
import { gmailThreadUrl } from "@/mail/gmail-link"
import { checkReturnDay, isOnPage } from "@/mail/snooze"
import type {
  Account,
  FinanceDocument,
  FinanceQuery,
  FinanceSummary,
  MailSource,
  NewSender,
  PersonMail,
  SenderRule,
  SenderRuleChoice,
} from "@/mail/source"
import { parseListUnsubscribe } from "@/unsubscribe/headers"
import { senderMailbox } from "@/unsubscribe/model"
import type { SenderUnsubscribe, UnsubscribeRequest, UnsubscribeResult } from "@/unsubscribe/model"
import { defaultOneClickPost } from "@/unsubscribe/one-click"
import type { OneClickPost } from "@/unsubscribe/one-click-error"
import { runUnsubscribe } from "@/unsubscribe/run"

export const DAY_MS = 24 * 60 * 60 * 1000
const CONNECT_PATH = appPath("/api/accounts/connect")
const CATEGORY_PREFIX = "CATEGORY_"
const PERSONAL_CATEGORY = "CATEGORY_PERSONAL"
const QUOTES = /^"|"$/g

export interface MailInsights {
  askOf: (message: StoredMessage) => string
  actionOf: (message: StoredMessage) => string
  suggestedFor: (senderId: string) => SenderRule | undefined
  isCurrent: (messageId: string) => boolean
}

export const PLAIN_INSIGHTS: MailInsights = {
  askOf: (message) => message.subject,
  actionOf: () => "",
  suggestedFor: () => undefined,
  isCurrent: () => true,
}

interface AccountMail {
  accountId: string
  address: string
  message: StoredMessage
}

export function senderName(from: string) {
  const angle = from.indexOf("<")
  const name = angle > 0 ? from.slice(0, angle).trim().replace(QUOTES, "") : ""
  return name || senderAddress(from)
}

function isInbox(message: StoredMessage) {
  return message.labels.includes(INBOX_LABEL) && !message.labels.includes(TRASH_LABEL)
}

function isBetterUnsubscribeSource(current: StoredMessage, candidate: StoredMessage) {
  const hasHeader = Boolean(candidate.listUnsubscribe)
  if (hasHeader !== Boolean(current.listUnsubscribe)) return hasHeader
  return candidate.date > current.date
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
  now: () => number = Date.now,
  apiFor: GmailApiFactory = googleAccountDeps(config).apiFor,
  kindOf: (message: StoredMessage) => string = () => UNKNOWN_KIND,
  insights: MailInsights = PLAIN_INSIGHTS,
  post: OneClickPost = defaultOneClickPost(config.unsubscribeTimeoutMs)
): MailSource {
  const connectedIds = () => listAccountIds(config.accountsDir)
  const accountIds = () => movedAccounts(config.dataDir, connectedIds())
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

  const rules = () => senderRules(config.dataDir)

  const recentMail = () =>
    allMail().filter((mail) => mail.message.date >= recentSince())

  const mailOnPage = (): Array<AccountMail> =>
    accountIds().flatMap((accountId) => {
      const address = addressOf(accountId)
      return withStore(config.dataDir, accountId, (store) => {
        const messages = store.messagesSince(0)
        const isAnswered = answeredCheck(store, messages)
        const days = returnDays(store)
        return messages
          .filter(({ id, date }) => isOnPage(date, days.get(id), recentSince(), now()))
          .filter((message) => !isAnswered(message))
          .map((message) => ({ accountId, address, message }))
      })
    })

  const snooze = async (mailId: string, returnDay: string) => {
    checkReturnDay(returnDay, now())
    const holder = accountIds().find((accountId) =>
      withStore(config.dataDir, accountId, (store) => store.messageById(mailId) !== undefined)
    )
    if (!holder) throw new Error(`mail ${mailId} is not in any connected account`)
    withExistingStore(config.dataDir, holder, (store) => rememberReturnDay(store, mailId, returnDay))
  }

  const toAccount = (accountId: string): Account => {
    const status = accountStatus(config, accountId, now())
    const account: Account = {
      id: accountId,
      address: addressOf(accountId),
      state: status.state,
      reason: status.reason,
      syncing: status.syncing,
    }
    return status.state === "needs_login"
      ? { ...account, loginUrl: CONNECT_PATH }
      : account
  }

  const toPerson = ({ address, message }: AccountMail): PersonMail => ({
    id: message.id,
    from: senderName(message.sender),
    account: address,
    ask: insights.askOf(message),
    draft: "",
    gmailUrl: gmailThreadUrl(address, message.threadId),
  })

  const newSenders = (): Array<NewSender> => {
    const known = rules()
    const unsubscribeOf = unsubscribeLookup()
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
        kind: kindOf(newest),
        lastSubject: newest.subject,
        suggested: insights.suggestedFor(id),
        unsubscribe: unsubscribeOf(id),
      }
    })
  }

  const financeSummary = (): FinanceSummary => {
    const finance = recentMail().filter(({ message }) => isFinanceKind(kindOf(message)))
    const filed = finance
      .map(({ message }) => message)
      .filter((message) => !insights.actionOf(message))
    return {
      actions: finance
        .filter(({ message }) => insights.actionOf(message))
        .map(({ address, message }) => ({
          id: message.id,
          from: senderName(message.sender),
          fact: insights.actionOf(message),
          account: address,
        })),
      filed: filed.length,
      byKind: FINANCE_KINDS.map(({ kind }) => ({
        kind,
        count: filed.filter((message) => kindOf(message) === kind).length,
      })).filter((entry) => entry.count > 0),
    }
  }

  const financeDocuments = (query: FinanceQuery): Array<FinanceDocument> => {
    const docs = allMail()
      .filter(({ message }) => !message.labels.includes(TRASH_LABEL))
      .map(({ address, message }) => ({ address, message, kind: kindOf(message) }))
      .filter(({ kind }) => isFinanceKind(kind))
      .map(({ address, message, kind }) => ({
        id: message.id,
        kind,
        from: senderName(message.sender),
        fact: shortenAsk(message.subject),
        date: message.date,
        account: address,
        gmailUrl: gmailThreadUrl(address, message.threadId),
      }))
    return findFinanceDocuments(docs, query)
  }

  const countByRule = (rule: SenderRule) => {
    const known = rules()
    return recentMail().filter(
      (mail) => known.get(senderAddress(mail.message.sender)) === rule
    ).length
  }

  const saveSenderRules = async (choices: Array<SenderRuleChoice>) =>
    storeRules(config.dataDir, choices.map(({ senderId, rule }) => [senderId, rule]))

  const archiveMail = (): Array<AccountMail> =>
    allMail().filter(
      ({ message }) =>
        !isInbox(message) &&
        !message.labels.includes(TRASH_LABEL) &&
        !message.labels.includes(SENT_LABEL)
    )

  const toArchiveMails = (mails: Array<AccountMail>): Array<ArchiveMail> => {
    const repliedThreads = new Set(
      allMail()
        .filter(({ message }) => message.labels.includes(SENT_LABEL))
        .map(({ message }) => message.threadId)
    )
    return mails.map(({ address, message }) => ({
      id: message.id,
      senderId: senderAddress(message.sender),
      senderName: senderName(message.sender),
      kind: kindOf(message),
      account: address,
      subject: message.subject,
      unread: message.labels.includes(UNREAD_LABEL),
      repliedTo: repliedThreads.has(message.threadId),
    }))
  }

  const clearableMail = () =>
    toArchiveMails(archiveMail()).map((mail) => ({
      ...mail,
      outdated: isGovernmentAddress(mail.senderId) && !insights.isCurrent(mail.id),
    }))

  const unsubscribeSources = (mails: Array<AccountMail>) => {
    const bySender = new Map<string, Map<string, AccountMail>>()
    mails.forEach((mail) => {
      const senderId = senderAddress(mail.message.sender)
      const byAccount = bySender.get(senderId) ?? new Map<string, AccountMail>()
      const current = byAccount.get(mail.accountId)
      if (!current || isBetterUnsubscribeSource(current.message, mail.message)) byAccount.set(mail.accountId, mail)
      bySender.set(senderId, byAccount)
    })
    return bySender
  }

  const unsubscribeLookup = () => {
    const mails = allMail()
    const guardedSenders = new Set(
      toArchiveMails(mails)
        .filter(isGuarded)
        .map((mail) => mail.senderId)
    )
    const sources = unsubscribeSources(mails)
    const statuses = new Map(
      accountIds().map((accountId) => [
        accountId,
        withStore(config.dataDir, accountId, (store) => store.unsubscribeStatuses()),
      ])
    )
    return (senderId: string): SenderUnsubscribe => ({
      guarded: guardedSenders.has(senderId),
      mailboxes: [...(sources.get(senderId)?.values() ?? [])].map(({ accountId, address, message }) =>
        senderMailbox(
          address,
          parseListUnsubscribe(message.listUnsubscribe, message.listUnsubscribePost),
          statuses.get(accountId)?.get(senderId)
        )
      ),
    })
  }

  const unsubscribe = async (request: UnsubscribeRequest): Promise<UnsubscribeResult> => {
    const sender = unsubscribeLookup()(request.senderId)
    const outcomes = await runUnsubscribe(sender, request, post, now())
    const accountByAddress = new Map(accountIds().map((accountId) => [addressOf(accountId), accountId]))
    outcomes.forEach((outcome) => {
      const accountId = accountByAddress.get(outcome.account)
      if (!accountId) return
      withStore(config.dataDir, accountId, (store) => store.setUnsubscribeStatus(request.senderId, outcome.status))
    })
    if (request.dropAfter && !sender.guarded) await saveSenderRules([{ senderId: request.senderId, rule: "drop" }])
    return { senderId: request.senderId, dropAfter: request.dropAfter, outcomes }
  }

  type Move = (api: ReturnType<GmailApiFactory>, id: string) => Promise<void>

  interface Relabel {
    command: Command
    move: Move
    save: (store: AccountStore, message: StoredMessage) => void
  }

  interface Moved {
    moved: Array<string>
    failure?: Error
  }

  const relabelAccount = async (
    accountId: string,
    messages: Array<StoredMessage>,
    step: Relabel
  ): Promise<Moved> => {
    const api = apiFor(loadAccountFile(config.accountsDir, accountId).tokens)
    const moved: Array<string> = []
    for (const message of messages) {
      try {
        await step.move(api, message.id)
      } catch (cause) {
        const failure = new Error(
          `moving message ${message.id} of account ${accountId} failed after ${moved.length} moved`,
          { cause }
        )
        return { moved, failure }
      }
      withStore(config.dataDir, accountId, (store) =>
        step.save(store, message)
      )
      moved.push(message.id)
    }
    return { moved }
  }

  const relabel = async (ids: Array<string>, step: Relabel): Promise<Moved> => {
    const wanted = new Set(ids)
    const held = accountIds()
      .map((accountId) => ({
        accountId,
        mine: withStore(config.dataDir, accountId, (store) =>
          store.messagesSince(0).filter((message) => wanted.has(message.id))
        ),
      }))
      .filter(({ mine }) => mine.length > 0)
    if (held.length === 0) {
      accountIds().forEach((accountId) =>
        recordCommand(config.dataDir, accountId, now(), { command: step.command, count: 0, orderedBy: "page" })
      )
      return { moved: [] }
    }
    const moved: Array<string> = []
    for (const { accountId, mine } of held) {
      const result = await relabelAccount(accountId, mine, step)
      moved.push(...result.moved)
      recordCommand(config.dataDir, accountId, now(), {
        command: step.command,
        count: result.moved.length,
        orderedBy: "page",
        failure: result.failure,
      })
      if (result.failure) return { moved, failure: result.failure }
    }
    return { moved }
  }

  const ruleOf = (senderId: string) => rules().get(senderId) as SenderRule | undefined

  const restoreRule = (senderId: string, rule: SenderRule | undefined) =>
    storeRules(config.dataDir, [[senderId, rule]])

  const trashSender = async (senderId: string, { alwaysDrop }: TrashOptions = ALWAYS_DROP): Promise<TrashBatch> => {
    const ids = trashableIds(clearableMail(), senderId)
    const previousRule = ruleOf(senderId)
    const { moved, failure } = await relabel(ids, {
      command: "trash",
      move: (api, id) => api.trashMessage(id),
      save: saveTrashed,
    })
    if (alwaysDrop) await saveSenderRules([{ senderId, rule: "drop" }])
    const batch: TrashBatch = { senderId, ids: moved, previousRule }
    if (!failure) return batch
    console.error(failure)
    return { ...batch, failure: failure.message }
  }

  const isTrashedOf = (senderId: string) => {
    const trashed = new Set(
      allMail()
        .filter(
          ({ message }) =>
            message.labels.includes(TRASH_LABEL) &&
            senderAddress(message.sender) === senderId
        )
        .map(({ message }) => message.id)
    )
    return (id: string) => trashed.has(id)
  }

  const undoTrash = async (batch: TrashBatch) => {
    restoreRule(batch.senderId, batch.previousRule)
    const { failure } = await relabel(restorableIds(batch, isTrashedOf(batch.senderId)), {
      command: "undo",
      move: (api, id) => api.untrashMessage(id),
      save: (store, message) =>
        store.upsertMessage({ ...message, labels: message.labels.filter((label) => label !== TRASH_LABEL) }),
    })
    if (failure) throw failure
  }

  return {
    archiveSenders: async () => summarizeArchive(clearableMail(), unsubscribeLookup()),
    trashSender,
    undoTrash,
    unsubscribe,
    accounts: async () => connectedIds().map(toAccount),
    removeAccount: async (accountId) => removeAccountFiles(config, accountId),
    peopleMails: async () =>
      mailOnPage()
        .filter((mail) => isInbox(mail.message) && isPersonal(mail.message))
        .map(toPerson),
    financeSummary: async () => financeSummary(),
    financeDocuments: async (query) => financeDocuments(query),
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
    sendReply: (mailId, body) => sendReply({ config, apiFor, now }, mailId, body),
    snooze,
  }
}
