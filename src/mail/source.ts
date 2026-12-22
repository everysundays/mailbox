import type { ArchiveSummary, TrashBatch, TrashOptions } from "@/mail/archive"
import type { SenderUnsubscribe, UnsubscribeRequest, UnsubscribeResult } from "@/unsubscribe/model"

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
  from: string
  account: string
  ask: string
  draft: string
  gmailUrl: string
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

export type SenderRule = "keep" | "look" | "drop"

export const SENDER_RULES: ReadonlyArray<SenderRule> = ["keep", "look", "drop"]

export interface NewSender {
  id: string
  name: string
  count: number
  kind: string
  lastSubject: string
  suggested?: SenderRule
  unsubscribe: SenderUnsubscribe
}

export interface SenderRuleChoice {
  senderId: string
  rule: SenderRule
}

export interface AutoHandled {
  deleted: number
  kept: number
}

export interface MailSource {
  accounts: () => Promise<Array<Account>>
  removeAccount: (accountId: string) => Promise<void>
  peopleMails: () => Promise<Array<PersonMail>>
  financeSummary: () => Promise<FinanceSummary>
  financeDocuments: (query: FinanceQuery) => Promise<Array<FinanceDocument>>
  newSenders: () => Promise<Array<NewSender>>
  autoHandled: () => Promise<AutoHandled>
  archiveBacklog: () => Promise<number>
  saveSenderRules: (rules: Array<SenderRuleChoice>) => Promise<void>
  sendReply: (mailId: string, body: string) => Promise<void>
  snooze: (mailId: string, returnDay: string) => Promise<void>
  archiveSenders: () => Promise<ArchiveSummary>
  trashSender: (senderId: string, options?: TrashOptions) => Promise<TrashBatch>
  undoTrash: (batch: TrashBatch) => Promise<void>
  unsubscribe: (request: UnsubscribeRequest) => Promise<UnsubscribeResult>
}
