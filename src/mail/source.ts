import type { ArchiveSummary, TrashBatch, TrashOptions } from "@/mail/archive"
import type { UnsubscribeOutcome, UnsubscribeRequest, UnsubscribeResult } from "@/unsubscribe/model"

export type AccountState = "ok" | "quiet" | "needs_login"

export interface Account {
  id: string
  address: string
  state: AccountState
  reason?: string
  loginUrl?: string
  syncing?: boolean
}

export interface PersonMail {
  id: string
  senderId: string
  from: string
  account: string
  ask: string
  draft: string
  gmailUrl: string
  lowPriority: boolean
  raised: boolean
}

export interface FinanceAction {
  id: string
  from: string
  fact: string
  account: string
}

export interface FinanceKindCount {
  kind: string
  count: number
}

export interface FinanceSummary {
  actions: Array<FinanceAction>
  filed: number
  byKind: Array<FinanceKindCount>
}

export interface FinanceDocument {
  id: string
  kind: string
  from: string
  fact: string
  date: number
  account: string
  gmailUrl: string
}

export interface FinanceQuery {
  kind?: string
  text?: string
}

export const SENDER_RULES = ["keep", "look", "drop", "person"] as const

export type SenderRule = (typeof SENDER_RULES)[number]

export type SenderChoice = Extract<SenderRule, "person" | "drop">

export interface DroppedSender {
  outcomes: Array<UnsubscribeOutcome>
  kept: number
}

export interface NewSender {
  id: string
  name: string
  count: number
  newest: Array<SenderMail>
}

export interface SenderMail {
  id: string
  subject: string
  summary: string
  date: number
  gmailUrl: string
}

export const NEWEST_MAILS = 7

export interface TrashedMails {
  senderId: string
  ids: Array<string>
  inboxIds: Array<string>
}

export interface RefilledSender {
  ids: Array<string>
  left: number
}

export interface EmptiedSender extends TrashedMails {
  kept: number
  left: number
}

export interface SenderRuleChoice {
  senderId: string
  rule: SenderRule
}

export interface AutoHandled {
  deleted: number
  kept: number
}

export type SentReply = "sent" | "other-text-sent-before"

export interface MailSource {
  accounts: () => Promise<Array<Account>>
  removeAccount: (accountId: string) => Promise<void>
  peopleMails: () => Promise<Array<PersonMail>>
  financeSummary: () => Promise<FinanceSummary>
  financeDocuments: (query: FinanceQuery) => Promise<Array<FinanceDocument>>
  newSenders: () => Promise<Array<NewSender>>
  senderMails: (senderId: string) => Promise<Array<SenderMail>>
  autoHandled: () => Promise<AutoHandled>
  archiveBacklog: () => Promise<number>
  saveSenderRules: (rules: Array<SenderRuleChoice>) => Promise<void>
  dropSender: (senderId: string) => Promise<DroppedSender>
  emptySender: (senderId: string) => Promise<EmptiedSender>
  refillSender: (trashed: TrashedMails) => Promise<RefilledSender>
  sendReply: (mailId: string, body: string) => Promise<SentReply>
  snooze: (mailId: string, returnDay: string) => Promise<void>
  trashMail: (mailId: string) => Promise<void>
  archiveMail: (mailId: string) => Promise<void>
  restoreMail: (mailId: string) => Promise<void>
  setLowPriority: (senderId: string, low: boolean) => Promise<void>
  releaseSender: (senderId: string) => Promise<void>
  archiveSenders: () => Promise<ArchiveSummary>
  trashSender: (senderId: string, options?: TrashOptions) => Promise<TrashBatch>
  undoTrash: (batch: TrashBatch) => Promise<void>
  unsubscribe: (request: UnsubscribeRequest) => Promise<UnsubscribeResult>
}
