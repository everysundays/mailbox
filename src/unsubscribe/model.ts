export type UnsubscribeWay = "one-click" | "mail" | "link" | "none"

export type UnsubscribeState = "unsubscribed" | "waiting" | "failed"

export type FailReason =
  | "guarded"
  | "no-way"
  | "unsafe-url"
  | "blocked-host"
  | "redirect"
  | "http-status"
  | "timeout"
  | "network"

export interface UnsubscribeStatus {
  state: UnsubscribeState
  at: number
  reason?: FailReason
}

export interface UnsubscribeMethod {
  way: UnsubscribeWay
  url?: string
}

export interface SenderMailbox extends UnsubscribeMethod {
  account: string
  status?: UnsubscribeStatus
}

export interface SenderUnsubscribe {
  guarded: boolean
  mailboxes: Array<SenderMailbox>
}

export interface UnsubscribeRequest {
  senderId: string
  accounts: Array<string>
  dropAfter: boolean
}

export interface UnsubscribeOutcome {
  account: string
  way: UnsubscribeWay
  status: UnsubscribeStatus
}

export interface UnsubscribeResult {
  senderId: string
  dropAfter: boolean
  outcomes: Array<UnsubscribeOutcome>
}

export type RowState = "open" | "done" | "no-way" | "guarded"

export function senderMailbox(account: string, method: UnsubscribeMethod, status?: UnsubscribeStatus): SenderMailbox {
  const mailbox = { account, ...method }
  return status ? { ...mailbox, status } : mailbox
}

export function isUnsubscribed(mailbox: SenderMailbox) {
  return mailbox.status?.state === "unsubscribed"
}

export function canUnsubscribe(mailbox: SenderMailbox) {
  return mailbox.way !== "none" && !isUnsubscribed(mailbox)
}

export function canUnsubscribeAtOnce(sender: SenderUnsubscribe) {
  return !sender.guarded && sender.mailboxes.some((m) => m.way === "one-click" && canUnsubscribe(m))
}

export function unsubscribedCount(outcomes: Array<UnsubscribeOutcome>) {
  return outcomes.filter((o) => o.status.state === "unsubscribed").length
}

export function rowState(sender: SenderUnsubscribe): RowState {
  if (sender.guarded) return "guarded"
  if (sender.mailboxes.some(canUnsubscribe)) return "open"
  if (sender.mailboxes.some(isUnsubscribed)) return "done"
  return "no-way"
}

export function applyOutcomes(sender: SenderUnsubscribe, outcomes: Array<UnsubscribeOutcome>): SenderUnsubscribe {
  const byAccount = new Map(outcomes.map((o) => [o.account, o.status]))
  return {
    ...sender,
    mailboxes: sender.mailboxes.map((m) => {
      const status = byAccount.get(m.account)
      return status ? { ...m, status } : m
    }),
  }
}
