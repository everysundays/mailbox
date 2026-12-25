import { appPath } from "@/base-path"
import type { GmailApiFactory } from "@/gmail/accounts"
import { removeAccountFiles } from "@/gmail/accounts"
import { answeredCheck } from "@/gmail/answered"
import type { GmailConfig } from "@/gmail/config"
import { recordCommand } from "@/gmail/commands"
import { googleAccountDeps } from "@/gmail/google"
import { INBOX_LABEL, SENT_LABEL, TRASH_LABEL, UNREAD_LABEL, onlySender, senderAddress } from "@/gmail/message"
import { lowPrioritySenders, saveLowPriority } from "@/gmail/priority"
import { sendReply } from "@/gmail/reply"
import { dropCandidates, senderRulesStep } from "@/gmail/schedule"
import {
  ALWAYS_DROP,
  SUSPICIOUS_KIND,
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
import { isNotFound, isSignedOut } from "@/gmail/errors"
import { holdMail, saveMove } from "@/gmail/moves"
import type { HeldMail, MoveEffect } from "@/gmail/moves"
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
import { forgetEmptied, saveEmptied, saveTrashed } from "@/gmail/trashed"
import { shortenAsk } from "@/mail/text"
import { FINANCE_KINDS, findFinanceDocuments, isFinanceKind } from "@/mail/finance"
import { gmailThreadUrl } from "@/mail/gmail-link"
import { checkReturnDay, isOnPage } from "@/mail/snooze"
import { NEWEST_MAILS } from "@/mail/source"
import type {
  Account,
  DroppedSender,
  EmptiedSender,
  FinanceDocument,
  FinanceQuery,
  FinanceSummary,
  MailSource,
  NewSender,
  PersonMail,
  RefilledSender,
  SenderMail,
  SenderRule,
  SenderRuleChoice,
  TrashedMails,
} from "@/mail/source"
import { parseListUnsubscribe } from "@/unsubscribe/headers"
import { isUnsubscribed, senderMailbox } from "@/unsubscribe/model"
import type {
  FailReason,
  SenderMailbox,
  SenderUnsubscribe,
  UnsubscribeOutcome,
  UnsubscribeRequest,
  UnsubscribeResult,
  UnsubscribeStatus,
} from "@/unsubscribe/model"
import { defaultOneClickPost } from "@/unsubscribe/one-click"
import type { OneClickPost } from "@/unsubscribe/one-click-error"
import { runUnsubscribe } from "@/unsubscribe/run"

export const DAY_MS = 24 * 60 * 60 * 1000
const CONNECT_PATH = appPath("/api/accounts/connect")
const CATEGORY_PREFIX = "CATEGORY_"
const PERSONAL_CATEGORY = "CATEGORY_PERSONAL"
const QUOTES = /^"|"$/g
const MOVES_AT_ONCE = 5

export interface MailInsights {
  askOf: (message: StoredMessage) => string
  actionOf: (message: StoredMessage) => string
  isCurrent: (messageId: string) => boolean
  mayTrashByKind: (message: StoredMessage) => boolean
}

export const PLAIN_INSIGHTS: MailInsights = {
  askOf: (message) => message.subject,
  actionOf: () => "",
  isCurrent: () => true,
  mayTrashByKind: () => true,
}

export interface GmailSource extends MailSource {
  retryUnsubscribes: () => Promise<Array<UnsubscribeOutcome>>
}

interface AccountMail {
  accountId: string
  address: string
  message: StoredMessage
}

interface Relabel {
  command: MoveEffect
  move: (api: ReturnType<GmailApiFactory>, id: string) => Promise<void>
  save: (store: AccountStore, message: StoredMessage) => void
  isWholeSender?: boolean
  isKept?: (api: ReturnType<GmailApiFactory>, message: StoredMessage) => Promise<boolean>
}

interface Moved {
  moved: Array<string>
  kept: Array<string>
  gone: Array<string>
  failure?: Error
}

interface MovedAccount extends Moved {
  count: number
}

const TRASH_STEP: Relabel = {
  command: "trash",
  move: (api, id) => api.trashMessage(id),
  save: saveTrashed,
}

const ARCHIVE_STEP: Relabel = {
  command: "archive",
  move: (api, id) => api.archiveMessage(id),
  save: (store, message) =>
    store.upsertMessage({ ...message, labels: message.labels.filter((label) => label !== INBOX_LABEL) }),
}

const RETURN_STEP: Relabel = {
  command: "undo",
  move: (api, id) => api.returnToInbox(id),
  save: (store, message) =>
    store.upsertMessage({
      ...message,
      labels: [...message.labels.filter((label) => label !== TRASH_LABEL && label !== INBOX_LABEL), INBOX_LABEL],
    }),
}

const UNTRASH_STEP: Relabel = {
  command: "undo",
  move: (api, id) => api.untrashMessage(id),
  save: (store, message) =>
    store.upsertMessage({ ...message, labels: message.labels.filter((label) => label !== TRASH_LABEL) }),
}

const EMPTY_STEP: Relabel = {
  ...TRASH_STEP,
  save: saveEmptied,
  isWholeSender: true,
  isKept: async (api, { threadId }) => (await api.threadLabels(threadId)).includes(SENT_LABEL),
}

const refillStep = (step: Relabel): Relabel => ({
  ...step,
  isWholeSender: true,
  save: (store, message) => {
    step.save(store, message)
    forgetEmptied(store, message.id)
  },
})

export function senderName(from: string) {
  const angle = from.indexOf("<")
  const name = angle > 0 ? from.slice(0, angle).trim().replace(QUOTES, "") : ""
  return name || senderAddress(from)
}

function isInbox(message: StoredMessage) {
  return message.labels.includes(INBOX_LABEL) && !message.labels.includes(TRASH_LABEL)
}

function isLive({ labels }: StoredMessage) {
  return !labels.includes(TRASH_LABEL) && !labels.includes(SENT_LABEL)
}

const unsubscribeMethod = ({ listUnsubscribe, listUnsubscribePost }: StoredMessage) =>
  parseListUnsubscribe(listUnsubscribe, listUnsubscribePost)

function unsubscribeRank(message: StoredMessage) {
  if (unsubscribeMethod(message).way === "one-click") return 2
  return message.listUnsubscribe ? 1 : 0
}

function isBetterUnsubscribeSource(current: StoredMessage, candidate: StoredMessage) {
  const gain = unsubscribeRank(candidate) - unsubscribeRank(current)
  return gain === 0 ? candidate.date > current.date : gain > 0
}

const needsReading = (status: UnsubscribeStatus | undefined) => status?.reason === "unknown-kind"

const needsOneClick = (status: UnsubscribeStatus | undefined) =>
  status?.state === "waiting" || status?.reason === "no-way"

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
): GmailSource {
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

  const liveMail = () => allMail().filter(({ message }) => isLive(message))

  const goneIds = () =>
    new Set(accountIds().flatMap((accountId) => withStore(config.dataDir, accountId, (store) => store.goneIds())))

  const withoutGone = (mails: Array<AccountMail>) => {
    const gone = goneIds()
    return mails.filter(({ message }) => !gone.has(message.id))
  }

  const mailFrom = (senderId: string) =>
    allMail().filter(({ message }) => senderAddress(message.sender) === senderId)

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

  const toPerson = ({ address, message }: AccountMail, low: Set<string>, raised: boolean): PersonMail => ({
    id: message.id,
    senderId: senderAddress(message.sender),
    from: senderName(message.sender),
    account: address,
    ask: insights.askOf(message),
    draft: "",
    gmailUrl: gmailThreadUrl(address, message.threadId),
    lowPriority: low.has(senderAddress(message.sender)),
    raised,
  })

  const newSenders = (): Array<NewSender> => {
    const known = rules()
    const since = recentSince()
    const groups = new Map<string, Array<AccountMail>>()
    withoutGone(liveMail()).forEach((mail) => {
      const id = senderAddress(mail.message.sender)
      if (known.has(id)) return
      const group = groups.get(id) ?? []
      group.push(mail)
      groups.set(id, group)
    })
    return [...groups]
      .filter(([, mails]) => mails.some(({ message }) => message.listUnsubscribe && message.date >= since))
      .map(([id, mails]) => {
        const newest = mails.sort((a, b) => b.message.date - a.message.date).slice(0, NEWEST_MAILS)
        return { id, name: senderName(newest[0].message.sender), count: mails.length, newest: newest.map(toSenderMail) }
      })
  }

  const toSenderMail = ({ address, message }: AccountMail): SenderMail => {
    const summary = insights.askOf(message)
    return {
      id: message.id,
      subject: message.subject,
      summary: summary === message.subject ? "" : summary,
      date: message.date,
      gmailUrl: gmailThreadUrl(address, message.threadId),
    }
  }

  const senderMails = (senderId: string) =>
    withoutGone(mailFrom(senderId))
      .filter(({ message }) => isLive(message))
      .map(toSenderMail)
      .sort((a, b) => b.date - a.date)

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

  const saveSenderRules = async (choices: Array<SenderRuleChoice>) => {
    storeRules(config.dataDir, choices.map(({ senderId, rule }) => [senderId, rule]))
    choices
      .filter(({ rule }) => rule === "person")
      .forEach(({ senderId }) => saveLowPriority(config.dataDir, senderId, false))
  }

  const mailInArchive = (): Array<AccountMail> =>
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
    toArchiveMails(mailInArchive()).map((mail) => ({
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

  const mailboxLookup = (mails: Array<AccountMail>) => {
    const sources = unsubscribeSources(mails)
    const statuses = new Map(
      accountIds().map((accountId) => [
        accountId,
        withStore(config.dataDir, accountId, (store) => store.unsubscribeStatuses()),
      ])
    )
    return (senderId: string) =>
      [...(sources.get(senderId)?.values() ?? [])].map(({ accountId, address, message }) =>
        senderMailbox(
          address,
          unsubscribeMethod(message),
          statuses.get(accountId)?.get(senderId)
        )
      )
  }

  const unsubscribeLookup = () => {
    const mails = allMail()
    const guardedSenders = new Set(
      toArchiveMails(mails)
        .filter(isGuarded)
        .map((mail) => mail.senderId)
    )
    const mailboxesOf = mailboxLookup(mails)
    return (senderId: string): SenderUnsubscribe => ({
      guarded: guardedSenders.has(senderId),
      mailboxes: mailboxesOf(senderId),
    })
  }

  const recordUnsubscribe = (senderId: string, outcomes: Array<UnsubscribeOutcome>) => {
    const accountByAddress = new Map(accountIds().map((accountId) => [addressOf(accountId), accountId]))
    outcomes.forEach((outcome) => {
      const accountId = accountByAddress.get(outcome.account)
      if (!accountId) return
      withStore(config.dataDir, accountId, (store) => store.setUnsubscribeStatus(senderId, outcome.status))
    })
  }

  const unsubscribe = async (request: UnsubscribeRequest): Promise<UnsubscribeResult> => {
    const outcomes = await runUnsubscribe(unsubscribeLookup()(request.senderId), request, post, now())
    recordUnsubscribe(request.senderId, outcomes)
    return { senderId: request.senderId, outcomes }
  }

  const readKindOf = (message: StoredMessage) => (insights.isCurrent(message.id) ? kindOf(message) : UNKNOWN_KIND)

  const trashKindOf = (message: StoredMessage) => (insights.mayTrashByKind(message) ? kindOf(message) : UNKNOWN_KIND)

  const mailToTrash = (senderId: string) =>
    new Set(
      accountIds().flatMap((accountId) =>
        withStore(config.dataDir, accountId, (store) =>
          dropCandidates(store, trashKindOf, senderId)
            .filter(({ guarded }) => !guarded)
            .map(({ message }) => message.id)
        )
      )
    )

  const isFromOnly = (senderId: string) => (mail: AccountMail) => onlySender(mail.message.sender) === senderId

  const mayUnsubscribeBy = (senderId: string, mails: Array<AccountMail>) => {
    if (mails.some(({ message }) => kindOf(message) === SUSPICIOUS_KIND)) return []
    const guarded = toArchiveMails(mails).map((mail, i) => isGuarded({ ...mail, kind: readKindOf(mails[i].message) }))
    return mails.filter((_, i) => !guarded[i]).filter(isFromOnly(senderId))
  }

  const refusalReason = (senderId: string, mails: Array<AccountMail>): FailReason => {
    const own = mails.filter(isFromOnly(senderId))
    if (own.length === 0) return "unclear-sender"
    return own.some(({ message }) => readKindOf(message) === UNKNOWN_KIND) ? "unknown-kind" : "guarded"
  }

  const unsubscribeDropped = async (
    senderId: string,
    mails: Array<AccountMail>,
    isWanted: (mailbox: SenderMailbox, usable: SenderMailbox | undefined) => boolean = () => true
  ) => {
    const refused = ({ account, way }: SenderMailbox): UnsubscribeOutcome => {
      const reason = refusalReason(senderId, mails.filter(({ address }) => address === account))
      return { account, way, status: { state: "failed", at: now(), reason } }
    }
    const free = mayUnsubscribeBy(senderId, mails)
    const usable = new Map(mailboxLookup(free)(senderId).map((mailbox) => [mailbox.account, mailbox]))
    const mailboxes = mailboxLookup(mails)(senderId)
      .filter((mailbox) => isWanted(mailbox, usable.get(mailbox.account)))
      .map((mailbox) => usable.get(mailbox.account) ?? mailbox)
    const isOpen = (mailbox: SenderMailbox) => usable.has(mailbox.account) || isUnsubscribed(mailbox)
    const open = mailboxes.filter(isOpen)
    const runOne = async (mailbox: SenderMailbox) => {
      const request = { senderId, accounts: [mailbox.account] }
      const outcomes = await runUnsubscribe({ guarded: false, mailboxes: [mailbox] }, request, post, now())
      recordUnsubscribe(senderId, outcomes)
      return outcomes
    }
    const refusals = mailboxes.filter((mailbox) => !isOpen(mailbox)).map(refused)
    recordUnsubscribe(senderId, refusals)
    const ran = await Promise.all(open.map(runOne))
    return [...ran.flat(), ...refusals]
  }

  const isFresh = (accountId: string) =>
    withStore(
      config.dataDir,
      accountId,
      (store) => !store.authError() && !store.syncError() && store.queuedIds().length === 0
    )

  const sendersToRetry = (fresh: Array<string>) => {
    const statuses = fresh.flatMap((accountId) =>
      withStore(config.dataDir, accountId, (store) => [...store.unsubscribeStatuses()])
    )
    const sendersThat = (needs: (status: UnsubscribeStatus) => boolean) =>
      new Set(statuses.filter(([, status]) => needs(status)).map(([senderId]) => senderId))
    const reading = sendersThat(needsReading)
    const oneClick = sendersThat(needsOneClick)
    if (reading.size + oneClick.size === 0) return []
    const ready = allMail()
      .filter(({ message }) => readKindOf(message) !== UNKNOWN_KIND)
      .filter(({ message }) => {
        const senderId = senderAddress(message.sender)
        return reading.has(senderId) || (oneClick.has(senderId) && unsubscribeMethod(message).way === "one-click")
      })
    return [...new Set(ready.map(({ message }) => senderAddress(message.sender)))]
  }

  const retryUnsubscribes = async () => {
    const fresh = accountIds().filter(isFresh)
    const addresses = new Set(fresh.map(addressOf))
    const outcomes: Array<UnsubscribeOutcome> = []
    for (const senderId of sendersToRetry(fresh)) {
      if (ruleOf(senderId) !== "drop") continue
      const ran = await unsubscribeDropped(
        senderId,
        mailFrom(senderId),
        ({ account, status }, usable) =>
          addresses.has(account) && (needsReading(status) || (needsOneClick(status) && usable?.way === "one-click"))
      )
      outcomes.push(...ran.filter(({ status }) => !needsReading(status) && !needsOneClick(status)))
    }
    return outcomes
  }

  const isUpToDate = (accountId: string) =>
    withStore(config.dataDir, accountId, (store) => !store.authError() && store.queuedIds().length === 0)

  const trashDropped = async (senderId: string) => {
    const step = senderRulesStep(trashKindOf, console.error, { orderedBy: "page", senderId })
    for (const accountId of accountIds().filter(isUpToDate)) await step({ config, apiFor, now }, accountId)
  }

  const dropSender = async (senderId: string): Promise<DroppedSender> => {
    await saveSenderRules([{ senderId, rule: "drop" }])
    const mails = mailFrom(senderId)
    const toTrash = mailToTrash(senderId)
    const kept = mails.filter(({ message }) => isLive(message) && !toTrash.has(message.id)).length
    void trashDropped(senderId).catch((cause: unknown) =>
      console.error(new Error("dropped mail waits for the next round", { cause }))
    )
    return { outcomes: await unsubscribeDropped(senderId, mails), kept }
  }

  const relabelAccount = async (
    accountId: string,
    mails: Array<HeldMail>,
    step: Relabel
  ): Promise<MovedAccount> => {
    const api = apiFor(loadAccountFile(config.accountsDir, accountId).tokens)
    const { isWholeSender = false } = step
    const atOnce = isWholeSender ? MOVES_AT_ONCE : 1
    const inOrder = isWholeSender ? [...mails].reverse() : mails
    const moved: Array<string> = []
    const kept: Array<string> = []
    const gone: Array<string> = []
    let count = 0
    const moveOne = async (mail: HeldMail) => {
      const { message } = mail
      try {
        if (await step.isKept?.(api, message)) {
          kept.push(message.id)
          return undefined
        }
        await step.move(api, message.id)
      } catch (cause) {
        if (isWholeSender && isNotFound(cause)) {
          withStore(config.dataDir, accountId, (store) => store.markGone(message.id))
          gone.push(message.id)
          return undefined
        }
        return new Error(
          `moving message ${message.id} of account ${accountId} failed after ${moved.length} moved`,
          { cause }
        )
      }
      const isFirst = withStore(config.dataDir, accountId, (store) =>
        saveMove(store, { ...mail, effect: step.command, save: step.save })
      )
      if (isFirst) count += 1
      moved.push(message.id)
      return undefined
    }
    for (let start = 0; start < inOrder.length; start += atOnce) {
      const results = await Promise.all(inOrder.slice(start, start + atOnce).map(moveOne))
      const failure = results.find((result) => result !== undefined)
      if (failure) return { moved, kept, gone, count, failure }
    }
    return { moved, kept, gone, count }
  }

  const relabel = async (ids: Array<string>, step: Relabel, notHeld?: Error): Promise<Moved> => {
    const wanted = new Set(ids)
    const held = accountIds()
      .map((accountId) => ({
        accountId,
        mine: withStore(config.dataDir, accountId, (store) =>
          store.write(() =>
            store
              .messagesSince(0)
              .filter((message) => wanted.has(message.id))
              .map((message) => holdMail(store, message))
          )
        ),
      }))
      .filter(({ mine }) => mine.length > 0)
    if (held.length === 0) {
      accountIds().forEach((accountId) =>
        recordCommand(config.dataDir, accountId, now(), {
          command: step.command,
          count: 0,
          orderedBy: "page",
          failure: notHeld,
        })
      )
      return { moved: [], kept: [], gone: [], failure: notHeld }
    }
    const moved: Array<string> = []
    const kept: Array<string> = []
    const gone: Array<string> = []
    let firstFailure: Error | undefined
    for (const { accountId, mine } of held) {
      const { count, failure, ...here } = await relabelAccount(accountId, mine, step)
      moved.push(...here.moved)
      kept.push(...here.kept)
      gone.push(...here.gone)
      if (count > 0 || failure)
        recordCommand(config.dataDir, accountId, now(), { command: step.command, count, orderedBy: "page", failure })
      firstFailure ??= failure
      if (failure && !isSignedOut(failure)) break
    }
    return { moved, kept, gone, failure: firstFailure }
  }

  const relabelOne = async (mailId: string, step: Relabel) => {
    const { failure } = await relabel([mailId], step, new Error(`mail ${mailId} is not in any connected account`))
    if (failure) throw failure
  }

  const ruleOf = (senderId: string) => rules().get(senderId) as SenderRule | undefined

  const restoreRule = (senderId: string, rule: SenderRule | undefined) =>
    storeRules(config.dataDir, [[senderId, rule]])

  const trashSender = async (
    senderId: string,
    { alwaysDrop, shownIds }: TrashOptions = ALWAYS_DROP
  ): Promise<TrashBatch> => {
    const ids = trashableIds(clearableMail(), senderId, shownIds)
    const previousRule = ruleOf(senderId)
    const { moved, failure } = await relabel(ids, TRASH_STEP)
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
    const { failure } = await relabel(restorableIds(batch, isTrashedOf(batch.senderId)), UNTRASH_STEP)
    if (failure) throw failure
  }

  const emptySender = async (senderId: string): Promise<EmptiedSender> => {
    const mails = withoutGone(mailFrom(senderId)).filter(({ message }) => isLive(message))
    const guarded = toArchiveMails(mails).map((mail, i) => isGuarded({ ...mail, kind: trashKindOf(mails[i].message) }))
    const wanted = mails.filter((_, i) => !guarded[i]).filter(isFromOnly(senderId))
    const guardedCount = mails.length - wanted.length
    if (wanted.length === 0) return { senderId, ids: [], inboxIds: [], kept: guardedCount, left: 0 }
    const { moved, kept, gone: goneNow, failure } = await relabel(
      wanted.map(({ message }) => message.id),
      EMPTY_STEP
    )
    if (failure) console.error(failure)
    const ids = new Set(moved)
    return {
      senderId,
      ids: moved,
      inboxIds: wanted.filter(({ message }) => isInbox(message) && ids.has(message.id)).map(({ message }) => message.id),
      kept: guardedCount + kept.length,
      left: wanted.length - moved.length - kept.length - goneNow.length,
    }
  }

  const refillSender = async ({ senderId, ids, inboxIds }: TrashedMails): Promise<RefilledSender> => {
    const ofSender = new Set(mailFrom(senderId).map(({ message }) => message.id))
    const trashed = ids.filter((id) => ofSender.has(id))
    const fromInbox = new Set(inboxIds)
    const steps: Array<[Array<string>, Relabel]> = [
      [trashed.filter((id) => fromInbox.has(id)), RETURN_STEP],
      [trashed.filter((id) => !fromInbox.has(id)), UNTRASH_STEP],
    ]
    const refilled: RefilledSender = { ids: [], left: 0 }
    for (const [wanted, step] of steps) {
      if (wanted.length === 0) continue
      const { moved, gone, failure } = await relabel(wanted, refillStep(step))
      if (failure) console.error(failure)
      refilled.ids.push(...moved)
      refilled.left += wanted.length - moved.length - gone.length
    }
    return refilled
  }

  return {
    archiveSenders: async () => summarizeArchive(clearableMail(), unsubscribeLookup()),
    trashSender,
    undoTrash,
    unsubscribe,
    accounts: async () => connectedIds().map(toAccount),
    removeAccount: async (accountId) => removeAccountFiles(config, accountId),
    peopleMails: async () => {
      const known = rules()
      const low = lowPrioritySenders(config.dataDir)
      const isRaised = ({ message }: AccountMail) => known.get(senderAddress(message.sender)) === "person"
      return mailOnPage()
        .filter((mail) => isInbox(mail.message) && (isPersonal(mail.message) || isRaised(mail)))
        .map((mail) => toPerson(mail, low, isRaised(mail)))
    },
    financeSummary: async () => financeSummary(),
    financeDocuments: async (query) => financeDocuments(query),
    newSenders: async () => newSenders(),
    senderMails: async (senderId) => senderMails(senderId),
    autoHandled: async () => ({
      deleted: countByRule("drop"),
      kept: countByRule("keep"),
    }),
    archiveBacklog: async () =>
      allMail().filter(
        (mail) => isInbox(mail.message) && mail.message.date < recentSince()
      ).length,
    saveSenderRules,
    dropSender,
    emptySender,
    refillSender,
    retryUnsubscribes,
    sendReply: (mailId, body) => sendReply({ config, apiFor, now }, mailId, body),
    snooze,
    trashMail: (mailId) => relabelOne(mailId, TRASH_STEP),
    archiveMail: (mailId) => relabelOne(mailId, ARCHIVE_STEP),
    restoreMail: (mailId) => relabelOne(mailId, RETURN_STEP),
    setLowPriority: async (senderId, low) => saveLowPriority(config.dataDir, senderId, low),
    releaseSender: async (senderId) => {
      if (ruleOf(senderId) === "person") restoreRule(senderId, undefined)
    },
  }
}
