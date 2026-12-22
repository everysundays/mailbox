import type {
  Account,
  AutoHandled,
  FinanceDocument,
  FinanceSummary,
  MailSource,
  NewSender,
  PersonMail,
  SenderRule,
  SenderRuleChoice,
} from "@/mail/source"
import { ALWAYS_DROP, isGuardedSender, restorableIds, summarizeArchive, trashableIds } from "@/mail/archive"
import type { ArchiveMail, TrashBatch, TrashOptions } from "@/mail/archive"
import { findFinanceDocuments } from "@/mail/finance"
import { gmailThreadUrl } from "@/mail/gmail-link"
import { checkReturnDay, isOnPage } from "@/mail/snooze"
import { ONE_CLICK_BODY, parseListUnsubscribe } from "@/unsubscribe/headers"
import { senderMailbox } from "@/unsubscribe/model"
import type { SenderMailbox, SenderUnsubscribe, UnsubscribeOutcome, UnsubscribeStatus } from "@/unsubscribe/model"
import type { OneClickPost } from "@/unsubscribe/one-click-error"
import { runUnsubscribe } from "@/unsubscribe/run"

export type FixtureDay = "normal" | "empty"

type NewSenderSeed = Omit<NewSender, "unsubscribe">

interface FixtureData {
  accounts: Array<Account>
  people: Array<PersonMail>
  finance: FinanceSummary
  newSenders: Array<NewSenderSeed>
  autoHandled: AutoHandled
  archiveBacklog: number
}

const ACCOUNTS: Array<Account> = [
  { id: "me", address: "me@example.com", state: "ok" },
  { id: "studio", address: "studio@example.com", state: "ok" },
  { id: "old", address: "old@example.com", state: "quiet" },
  { id: "shop", address: "shop@example.com", state: "quiet" },
  { id: "news", address: "news@example.com", state: "quiet" },
  { id: "school", address: "school@example.com", state: "quiet" },
  { id: "travel", address: "travel@example.com", state: "quiet" },
  {
    id: "work",
    address: "work@example.com",
    state: "needs_login",
    reason: "ต้องล็อกอินใหม่",
    loginUrl: "https://accounts.example.com/login",
  },
]

const PEOPLE: Array<PersonMail> = [
  {
    id: "p1",
    from: "คุณนิด",
    account: "studio@example.com",
    ask: "ขอใบเสนอราคางานเว็บรอบ 2 ภายในวันศุกร์ และถามว่าปรับราคาจากรอบแรกได้ไหม",
    draft: "ได้ครับ จะส่งให้ภายในพฤหัสนะครับ",
    gmailUrl: gmailThreadUrl("studio@example.com", "p1"),
  },
  {
    id: "p2",
    from: "คุณต้น",
    account: "me@example.com",
    ask: "ว่างคุยเรื่องเวิร์กช็อปสัปดาห์หน้าไหม",
    draft: "ว่างอังคารบ่ายครับ",
    gmailUrl: gmailThreadUrl("me@example.com", "p2"),
  },
]

const FINANCE: FinanceSummary = {
  actions: [{ id: "f1", from: "ธนาคาร", fact: "บัตรเครดิตครบกำหนดชำระ 20 ธ.ค.", account: "me@example.com" }],
  filed: 9,
  byKind: [
    { kind: "ใบเสร็จ", count: 6 },
    { kind: "โอนเงิน", count: 2 },
    { kind: "ธนาคาร", count: 1 },
  ],
}

const FINANCE_SEEDS: Array<Omit<FinanceDocument, "gmailUrl">> = [
  { id: "d1", kind: "ใบเสร็จ", from: "ร้านกาแฟ", fact: "ใบเสร็จ 145 บาท", date: Date.UTC(2026, 11, 16), account: "me@example.com" },
  { id: "d2", kind: "ใบเสร็จ", from: "บริการคลาวด์", fact: "ใบเสร็จ 20 USD", date: Date.UTC(2026, 11, 3), account: "studio@example.com" },
  { id: "d3", kind: "ใบเสร็จ", from: "ร้านกาแฟ", fact: "ใบเสร็จ 120 บาท", date: Date.UTC(2026, 10, 28), account: "me@example.com" },
  { id: "d4", kind: "ใบเสร็จ", from: "ร้านหนังสือ", fact: "ใบเสร็จ 380 บาท", date: Date.UTC(2026, 10, 22), account: "me@example.com" },
  { id: "d5", kind: "ใบเสร็จ", from: "ร้านอาหาร", fact: "ใบเสร็จ 1,240 บาท", date: Date.UTC(2026, 10, 12), account: "studio@example.com" },
  { id: "d6", kind: "ใบเสร็จ", from: "บริการเพลง", fact: "ใบเสร็จ 149 บาท", date: Date.UTC(2026, 10, 1), account: "me@example.com" },
  { id: "d7", kind: "โอนเงิน", from: "ธนาคาร", fact: "โอนเข้า 12,000 บาท", date: Date.UTC(2026, 11, 14), account: "studio@example.com" },
  { id: "d8", kind: "โอนเงิน", from: "ธนาคาร", fact: "โอนออก 3,500 บาท", date: Date.UTC(2026, 11, 5), account: "me@example.com" },
  { id: "d9", kind: "ธนาคาร", from: "ธนาคาร", fact: "บัตรเครดิตครบกำหนด 20 ธ.ค.", date: Date.UTC(2026, 11, 15), account: "me@example.com" },
]

const FINANCE_DOCUMENTS: Array<FinanceDocument> = FINANCE_SEEDS.map((seed) => ({
  ...seed,
  gmailUrl: gmailThreadUrl(seed.account, seed.id),
}))

const NEW_SENDERS: Array<NewSenderSeed> = [
  { id: "n1", name: "LinkedIn", kind: "แจ้งเตือนงาน", count: 11, lastSubject: "งานใหม่ที่ตรงกับคุณ 24 ตำแหน่ง", suggested: "drop" },
  { id: "n2", name: "บัตรเครดิต", kind: "โฆษณา", count: 4, lastSubject: "รับเครดิตเงินคืน 10% สุดสัปดาห์นี้", suggested: "drop" },
  { id: "n3", name: "จดหมายข่าวดีไซน์", kind: "จดหมายข่าว", count: 2, lastSubject: "เครื่องมือออกแบบใหม่ประจำสัปดาห์" },
]

interface MailboxSeed {
  account: string
  listUnsubscribe: string
  listUnsubscribePost: string
  status?: UnsubscribeStatus
}

const FIXTURE_UNSUBSCRIBED_AT = Date.UTC(2026, 11, 15)

const oneClick = (account: string, host: string): MailboxSeed => ({
  account,
  listUnsubscribe: `<mailto:unsubscribe@${host}>, <https://${host}/unsubscribe/one-click>`,
  listUnsubscribePost: ONE_CLICK_BODY,
})

const mailOnly = (account: string, host: string): MailboxSeed => ({
  account,
  listUnsubscribe: `<mailto:unsubscribe@${host}?subject=unsubscribe>`,
  listUnsubscribePost: "",
})

const linkOnly = (account: string, host: string): MailboxSeed => ({
  account,
  listUnsubscribe: `<https://${host}/preferences>`,
  listUnsubscribePost: "",
})

const noHeader = (account: string): MailboxSeed => ({ account, listUnsubscribe: "", listUnsubscribePost: "" })

const MAILBOX_SEEDS: Record<string, Array<MailboxSeed>> = {
  n1: [oneClick("me@example.com", "jobs.example.com"), oneClick("studio@example.com", "jobs.example.com"), mailOnly("news@example.com", "jobs.example.com")],
  n2: [noHeader("me@example.com")],
  n3: [{ ...oneClick("me@example.com", "design.example.com"), status: { state: "unsubscribed", at: FIXTURE_UNSUBSCRIBED_AT } }],
  a1: [oneClick("user1@example.com", "jobs.example.com"), oneClick("user2@example.com", "jobs.example.com"), mailOnly("user3@example.com", "jobs.example.com")],
  a2: [oneClick("user1@example.com", "alerts.example.com"), oneClick("user2@example.com", "alerts.example.com")],
  a3: [linkOnly("user1@example.com", "shop.example.com")],
  a4: [oneClick("user1@example.com", "news.example.com")],
  a5: [noHeader("user1@example.com")],
}

const acceptingOneClick: OneClickPost = async () => {}

const AUTO_HANDLED: AutoHandled = { deleted: 31, kept: 7 }

interface ArchiveSenderSeed {
  id: string
  name: string
  kind: string
  count: number
  unread: number
  guardedKind: number
  repliedTo: number
  accounts: Array<string>
  subject: string
}

const ARCHIVE_SEEDS: Array<ArchiveSenderSeed> = [
  { id: "a2", name: "แจ้งเตือนจากบริการ 37 ราย", kind: "แจ้งเตือน", count: 618, unread: 618, guardedKind: 41, repliedTo: 0, accounts: ["user1@example.com", "user2@example.com"], subject: "มีการเข้าสู่ระบบใหม่" },
  { id: "a3", name: "โฆษณาจากร้านค้า 22 ราย", kind: "โฆษณา", count: 253, unread: 253, guardedKind: 0, repliedTo: 0, accounts: ["user1@example.com"], subject: "ลดทั้งร้านสุดสัปดาห์นี้" },
  { id: "a1", name: "LinkedIn", kind: "แจ้งเตือนงาน", count: 214, unread: 214, guardedKind: 0, repliedTo: 0, accounts: ["user1@example.com", "user2@example.com", "user3@example.com"], subject: "งานใหม่ที่ตรงกับคุณ" },
  { id: "a4", name: "จดหมายข่าว 12 ราย", kind: "จดหมายข่าว", count: 140, unread: 96, guardedKind: 0, repliedTo: 0, accounts: ["user1@example.com"], subject: "สรุปประจำสัปดาห์" },
  { id: "a5", name: "บัตรเครดิต", kind: "โฆษณา", count: 88, unread: 80, guardedKind: 0, repliedTo: 6, accounts: ["user1@example.com"], subject: "รับเครดิตเงินคืน 10%" },
]

const GUARDED_FIXTURE_KIND = "ธนาคาร"

export const ARCHIVE_SENDER_IDS = ARCHIVE_SEEDS.map((seed) => seed.id)

function seedMails(seed: ArchiveSenderSeed): Array<ArchiveMail> {
  const plain = seed.count - seed.guardedKind - seed.repliedTo
  return Array.from({ length: seed.count }, (_, i) => ({
    id: `${seed.id}-${i}`,
    senderId: seed.id,
    senderName: seed.name,
    kind: i >= plain && i < plain + seed.guardedKind ? GUARDED_FIXTURE_KIND : seed.kind,
    account: seed.accounts[i % seed.accounts.length],
    subject: `${seed.subject} #${i + 1}`,
    unread: i < seed.unread,
    repliedTo: i >= plain + seed.guardedKind,
  }))
}

const ARCHIVE_MAILS = ARCHIVE_SEEDS.flatMap(seedMails)
const ARCHIVE_BACKLOG = ARCHIVE_MAILS.length

const DAYS: Record<FixtureDay, FixtureData> = {
  normal: {
    accounts: ACCOUNTS,
    people: PEOPLE,
    finance: FINANCE,
    newSenders: NEW_SENDERS,
    autoHandled: AUTO_HANDLED,
    archiveBacklog: ARCHIVE_BACKLOG,
  },
  empty: {
    accounts: ACCOUNTS,
    people: [],
    finance: FINANCE,
    newSenders: [],
    autoHandled: AUTO_HANDLED,
    archiveBacklog: ARCHIVE_BACKLOG,
  },
}

export interface SentReply {
  mailId: string
  body: string
}

export interface FixtureMailSource extends MailSource {
  sent: Array<SentReply>
  snoozed: Map<string, string>
  rules: Array<SenderRuleChoice>
  trash: Array<string>
  unsubscribes: Map<string, UnsubscribeStatus>
}

function newSenderMails(sender: NewSenderSeed): Array<ArchiveMail> {
  return (MAILBOX_SEEDS[sender.id] ?? []).map((seed) => ({
    id: `${sender.id}-${seed.account}`,
    senderId: sender.id,
    senderName: sender.name,
    kind: sender.kind,
    account: seed.account,
    subject: sender.lastSubject,
    unread: true,
    repliedTo: false,
  }))
}

function senderMails(senderId: string): Array<ArchiveMail> {
  const archived = ARCHIVE_MAILS.filter((m) => m.senderId === senderId)
  const fresh = NEW_SENDERS.find((s) => s.id === senderId)
  return fresh ? [...archived, ...newSenderMails(fresh)] : archived
}

const statusKey = (senderId: string, account: string) => `${senderId}/${account}`

export function createFixtureSource(
  day: FixtureDay = "normal",
  post: OneClickPost = acceptingOneClick
): FixtureMailSource {
  const data = DAYS[day]
  const accounts = [...data.accounts]
  const rules: Array<SenderRuleChoice> = []
  const sent: Array<SentReply> = []
  const snoozed = new Map<string, string>()
  const trash: Array<string> = []
  const unsubscribes = new Map<string, UnsubscribeStatus>()
  const mailboxesOf = (senderId: string): Array<SenderMailbox> =>
    (MAILBOX_SEEDS[senderId] ?? []).map((seed) =>
      senderMailbox(
        seed.account,
        parseListUnsubscribe(seed.listUnsubscribe, seed.listUnsubscribePost),
        unsubscribes.get(statusKey(senderId, seed.account)) ?? seed.status
      )
    )
  const unsubscribeOf = (senderId: string): SenderUnsubscribe => ({
    guarded: isGuardedSender(senderMails(senderId)),
    mailboxes: mailboxesOf(senderId),
  })
  const record = (senderId: string, outcomes: Array<UnsubscribeOutcome>) =>
    outcomes.forEach((o) => unsubscribes.set(statusKey(senderId, o.account), o.status))
  const archive = () => ARCHIVE_MAILS.filter((m) => !trash.includes(m.id))
  const hasRule = (senderId: string) => rules.some((r) => r.senderId === senderId)
  const setRule = (senderId: string, rule: SenderRule | undefined) => {
    const others = rules.filter((r) => r.senderId !== senderId)
    rules.splice(0, rules.length, ...others, ...(rule ? [{ senderId, rule }] : []))
  }

  return {
    rules,
    sent,
    snoozed,
    trash,
    unsubscribes,
    accounts: async () => [...accounts],
    removeAccount: async (accountId) => {
      const index = accounts.findIndex((a) => a.id === accountId)
      if (index < 0) throw new Error(`No connected account ${accountId}`)
      accounts.splice(index, 1)
    },
    peopleMails: async () => {
      const now = Date.now()
      return data.people
        .filter((p) => !sent.some((s) => s.mailId === p.id))
        .filter((p) => isOnPage(now, snoozed.get(p.id), now, now))
    },
    financeSummary: async () => data.finance,
    financeDocuments: async (query) => findFinanceDocuments(FINANCE_DOCUMENTS, query),
    newSenders: async () =>
      data.newSenders.filter((s) => !hasRule(s.id)).map((s) => ({ ...s, unsubscribe: unsubscribeOf(s.id) })),
    autoHandled: async () => data.autoHandled,
    archiveBacklog: async () => data.archiveBacklog,
    saveSenderRules: async (choices) => {
      rules.push(...choices.filter((c) => !hasRule(c.senderId)))
    },
    sendReply: async (mailId, body) => {
      sent.push({ mailId, body })
    },
    snooze: async (mailId, returnDay) => {
      checkReturnDay(returnDay, Date.now())
      snoozed.set(mailId, returnDay)
    },
    archiveSenders: async () => summarizeArchive(archive(), unsubscribeOf),
    trashSender: async (senderId, { alwaysDrop }: TrashOptions = ALWAYS_DROP): Promise<TrashBatch> => {
      const ids = trashableIds(archive(), senderId)
      trash.push(...ids)
      const previous = rules.find((r) => r.senderId === senderId)
      if (alwaysDrop) setRule(senderId, "drop")
      return previous ? { senderId, ids, previousRule: previous.rule } : { senderId, ids }
    },
    undoTrash: async (batch) => {
      const back = restorableIds(
        batch,
        (id) => trash.includes(id) && ARCHIVE_MAILS.some((m) => m.id === id && m.senderId === batch.senderId)
      )
      const kept = trash.filter((id) => !back.includes(id))
      trash.splice(0, trash.length, ...kept)
      setRule(batch.senderId, batch.previousRule)
    },
    unsubscribe: async (request) => {
      const sender = unsubscribeOf(request.senderId)
      const outcomes = await runUnsubscribe(sender, request, post, Date.now())
      record(request.senderId, outcomes)
      if (request.dropAfter && !sender.guarded) setRule(request.senderId, "drop")
      return { senderId: request.senderId, dropAfter: request.dropAfter, outcomes }
    },
  }
}
