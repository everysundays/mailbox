import type {
  Account,
  AutoHandled,
  FinanceSummary,
  MailSource,
  NewSender,
  PersonMail,
  SenderRuleChoice,
} from "@/mail/source"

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
  actions: [{ id: "f1", from: "ธนาคาร", fact: "บัตรเครดิตครบกำหนดชำระ 20 ธ.ค." }],
  filed: 9,
  byKind: [
    { kind: "ใบเสร็จ", count: 6 },
    { kind: "โอนเงิน", count: 2 },
    { kind: "ธนาคาร", count: 1 },
  ],
}

const NEW_SENDERS: Array<NewSender> = [
  { id: "n1", name: "LinkedIn", kind: "แจ้งเตือนงาน", count: 11, lastSubject: "งานใหม่ที่ตรงกับคุณ 24 ตำแหน่ง", suggested: "drop" },
  { id: "n2", name: "บัตรเครดิต", kind: "โฆษณา", count: 4, lastSubject: "รับเครดิตเงินคืน 10% สุดสัปดาห์นี้", suggested: "drop" },
  { id: "n3", name: "จดหมายข่าวดีไซน์", kind: "จดหมายข่าว", count: 2, lastSubject: "เครื่องมือออกแบบใหม่ประจำสัปดาห์" },
]

const AUTO_HANDLED: AutoHandled = { deleted: 31, kept: 7 }
const ARCHIVE_BACKLOG = 3340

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
}

export function createFixtureSource(day: FixtureDay = "normal"): FixtureMailSource {
  const data = DAYS[day]
  const rules: Array<SenderRuleChoice> = []
  const sent: Array<SentReply> = []
  const hasRule = (senderId: string) => rules.some((r) => r.senderId === senderId)

  return {
    rules,
    sent,
    accounts: async () => data.accounts,
    peopleMails: async () => data.people.filter((p) => !sent.some((s) => s.mailId === p.id)),
    financeSummary: async () => data.finance,
    newSenders: async () => data.newSenders.filter((s) => !hasRule(s.id)),
    autoHandled: async () => data.autoHandled,
    archiveBacklog: async () => data.archiveBacklog,
    saveSenderRules: async (choices) => {
      rules.push(...choices.filter((c) => !hasRule(c.senderId)))
    },
    sendReply: async (mailId, body) => {
      sent.push({ mailId, body })
    },
  }
}
