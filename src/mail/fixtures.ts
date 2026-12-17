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
import { restorableIds, summarizeArchive, trashableIds } from "@/mail/archive"
import type { ArchiveMail, TrashBatch } from "@/mail/archive"
import { findFinanceDocuments } from "@/mail/finance"

export type FixtureDay = "normal" | "empty"

interface FixtureData {
  accounts: Array<Account>
  people: Array<PersonMail>
  finance: FinanceSummary
  newSenders: Array<NewSender>
  autoHandled: AutoHandled
  archiveBacklog: number
}

const ACCOUNTS: Array<Account> = [
  { address: "me@example.com", state: "ok" },
  { address: "studio@example.com", state: "ok" },
  { address: "old@example.com", state: "quiet" },
  { address: "shop@example.com", state: "quiet" },
  { address: "news@example.com", state: "quiet" },
  { address: "school@example.com", state: "quiet" },
  { address: "travel@example.com", state: "quiet" },
  {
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
    relation: "ลูกค้า",
    account: "studio@example.com",
    ask: "ขอใบเสนอราคางานเว็บรอบ 2 ภายในศุกร์",
    due: "ศุกร์",
    draft: "ได้ครับ จะส่งให้ภายในพฤหัสนะครับ",
    gmailUrl: "https://mail.google.com/mail/u/0/#inbox/p1",
  },
  {
    id: "p2",
    from: "คุณต้น",
    relation: "เพื่อน",
    account: "me@example.com",
    ask: "ว่างคุยเรื่องเวิร์กช็อปสัปดาห์หน้าไหม",
    draft: "ว่างอังคารบ่ายครับ",
    gmailUrl: "https://mail.google.com/mail/u/0/#inbox/p2",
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

const FIXTURE_GMAIL_URL = "https://mail.google.com/mail/u/0/#inbox/"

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
  gmailUrl: `${FIXTURE_GMAIL_URL}${seed.id}`,
}))

const NEW_SENDERS: Array<NewSender> = [
  { id: "n1", name: "LinkedIn", kind: "แจ้งเตือนงาน", count: 11, lastSubject: "งานใหม่ที่ตรงกับคุณ 24 ตำแหน่ง", suggested: "drop" },
  { id: "n2", name: "บัตรเครดิต", kind: "โฆษณา", count: 4, lastSubject: "รับเครดิตเงินคืน 10% สุดสัปดาห์นี้", suggested: "drop" },
  { id: "n3", name: "จดหมายข่าวดีไซน์", kind: "จดหมายข่าว", count: 2, lastSubject: "เครื่องมือออกแบบใหม่ประจำสัปดาห์" },
]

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
  rules: Array<SenderRuleChoice>
  trash: Array<string>
}

export function createFixtureSource(day: FixtureDay = "normal"): FixtureMailSource {
  const data = DAYS[day]
  const rules: Array<SenderRuleChoice> = []
  const sent: Array<SentReply> = []
  const trash: Array<string> = []
  const archive = () => ARCHIVE_MAILS.filter((m) => !trash.includes(m.id))
  const hasRule = (senderId: string) => rules.some((r) => r.senderId === senderId)
  const setRule = (senderId: string, rule: SenderRule | undefined) => {
    const others = rules.filter((r) => r.senderId !== senderId)
    rules.splice(0, rules.length, ...others, ...(rule ? [{ senderId, rule }] : []))
  }

  return {
    rules,
    sent,
    trash,
    accounts: async () => data.accounts,
    peopleMails: async () => data.people.filter((p) => !sent.some((s) => s.mailId === p.id)),
    financeSummary: async () => data.finance,
    financeDocuments: async (query) => findFinanceDocuments(FINANCE_DOCUMENTS, query),
    newSenders: async () => data.newSenders.filter((s) => !hasRule(s.id)),
    autoHandled: async () => data.autoHandled,
    archiveBacklog: async () => data.archiveBacklog,
    saveSenderRules: async (choices) => {
      rules.push(...choices.filter((c) => !hasRule(c.senderId)))
    },
    sendReply: async (mailId, body) => {
      sent.push({ mailId, body })
    },
    archiveSenders: async () => summarizeArchive(archive()),
    trashSender: async (senderId): Promise<TrashBatch> => {
      const ids = trashableIds(archive(), senderId)
      trash.push(...ids)
      const previous = rules.find((r) => r.senderId === senderId)
      setRule(senderId, "drop")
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
  }
}
