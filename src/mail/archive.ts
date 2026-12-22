import { FINANCE_KIND_NAMES } from "@/mail/finance"
import type { SenderRule } from "@/mail/source"
import type { SenderUnsubscribe } from "@/unsubscribe/model"

export const PREVIEW_SIZE = 3

export const UNKNOWN_KIND = ""

export const PERSON_KIND = "คน"

export const SUSPICIOUS_KIND = "น่าสงสัย"

export const GOVERNMENT_KIND = "หน่วยราชการ"

export const AUTOMATED_KINDS: ReadonlyArray<string> = ["แจ้งเตือน", "โฆษณา", "จดหมายข่าว"]

export const PROTECTED_KINDS: ReadonlyArray<string> = [
  ...FINANCE_KIND_NAMES,
  GOVERNMENT_KIND,
  PERSON_KIND,
  SUSPICIOUS_KIND,
]

export interface ArchiveMail {
  id: string
  senderId: string
  senderName: string
  kind: string
  account: string
  subject: string
  unread: boolean
  repliedTo: boolean
  outdated?: boolean
}

export interface ArchiveSender {
  id: string
  name: string
  kind: string
  count: number
  unread: number
  kept: number
  accounts: Array<string>
  preview: Array<string>
  unsubscribe: SenderUnsubscribe
}

export interface ArchiveSummary {
  total: number
  guarded: number
  senders: Array<ArchiveSender>
}

export interface TrashBatch {
  senderId: string
  ids: Array<string>
  previousRule?: SenderRule
  failure?: string
}

export interface TrashOptions {
  alwaysDrop: boolean
}

export const ALWAYS_DROP: TrashOptions = { alwaysDrop: true }

const GOVERNMENT_ADDRESS = /[@.](go|mil)\.th$/

export function isGovernmentAddress(address: string) {
  return GOVERNMENT_ADDRESS.test(address)
}

export function isGuarded(mail: ArchiveMail) {
  return (
    mail.repliedTo || mail.outdated === true || mail.kind === UNKNOWN_KIND || PROTECTED_KINDS.includes(mail.kind)
  )
}

export function isGuardedSender(mails: Array<ArchiveMail>) {
  return mails.some(isGuarded)
}

export type UnsubscribeLookup = (senderId: string, mails: Array<ArchiveMail>) => SenderUnsubscribe

const guardOnly: UnsubscribeLookup = (_senderId, mails) => ({ guarded: isGuardedSender(mails), mailboxes: [] })

function toSender(mails: Array<ArchiveMail>, unsubscribeOf: UnsubscribeLookup): ArchiveSender {
  const [first] = mails
  return {
    id: first.senderId,
    name: first.senderName,
    kind: first.kind,
    count: mails.length,
    unread: mails.filter((m) => m.unread).length,
    kept: mails.filter(isGuarded).length,
    accounts: [...new Set(mails.map((m) => m.account))],
    preview: mails.filter((m) => !isGuarded(m)).slice(0, PREVIEW_SIZE).map((m) => m.subject),
    unsubscribe: unsubscribeOf(first.senderId, mails),
  }
}

export function summarizeArchive(mails: Array<ArchiveMail>, unsubscribeOf: UnsubscribeLookup = guardOnly): ArchiveSummary {
  const bySender = new Map<string, Array<ArchiveMail>>()
  mails.forEach((mail) => {
    bySender.set(mail.senderId, [...(bySender.get(mail.senderId) ?? []), mail])
  })
  return {
    total: mails.length,
    guarded: mails.filter(isGuarded).length,
    senders: [...bySender.values()].map((sender) => toSender(sender, unsubscribeOf)).sort((a, b) => b.count - a.count),
  }
}

export function trashableIds(mails: Array<ArchiveMail>, senderId: string): Array<string> {
  return mails.filter((m) => m.senderId === senderId && !isGuarded(m)).map((m) => m.id)
}

export function trashCount(sender: ArchiveSender) {
  return sender.count - sender.kept
}

export function restorableIds(
  batch: TrashBatch,
  trashedOfSender: (id: string) => boolean
): Array<string> {
  return batch.ids.filter(trashedOfSender)
}
