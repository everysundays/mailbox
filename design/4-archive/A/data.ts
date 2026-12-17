export const DAY = 'พฤ. 17 ธ.ค.'
export const BOXES = { live: 2, quiet: 5, off: { box: 'บัญชีบริษัท', why: 'ต้องล็อกอินใหม่' } }
export const PEOPLE = [
  { id: 'p1', from: 'คุณนิด', who: 'ลูกค้า', box: 'บริษัท', ask: 'ขอใบเสนอราคางานเว็บรอบ 2 ภายในศุกร์', due: 'ศุกร์', draft: 'ได้ครับ จะส่งให้ภายในพฤหัสนะครับ' },
  { id: 'p2', from: 'คุณต้น', who: 'เพื่อน', box: 'ส่วนตัว', ask: 'ว่างคุยเรื่องเวิร์กช็อปสัปดาห์หน้าไหม', draft: 'ว่างอังคารบ่ายครับ' },
]
export const FILED = { money: 9, note: 'ใบเสร็จ 6 · โอนเงิน 2 · ธนาคาร 1' }
export const LOOK = [{ id: 'l1', from: 'ธนาคาร', fact: 'บัตรเครดิตครบกำหนดชำระ 20 ธ.ค.' }]
export type Rule = 'keep' | 'look' | 'drop'
export const RULES: { v: Rule; t: string }[] = [
  { v: 'keep', t: 'เก็บเสมอ' },
  { v: 'look', t: 'ให้ดู' },
  { v: 'drop', t: 'ลบเสมอ' },
]
export const NEW_SENDERS = [
  { id: 'n1', from: 'LinkedIn', kind: 'แจ้งเตือนงาน', n: 11, last: 'งานใหม่ที่ตรงกับคุณ 24 ตำแหน่ง', rule: 'drop' as Rule },
  { id: 'n2', from: 'บัตรเครดิต', kind: 'โฆษณา', n: 4, last: 'รับเครดิตเงินคืน 10% สุดสัปดาห์นี้', rule: 'drop' as Rule },
  { id: 'n3', from: 'จดหมายข่าวดีไซน์', kind: 'จดหมายข่าว', n: 2, last: 'เครื่องมือออกแบบใหม่ประจำสัปดาห์', rule: undefined as Rule | undefined },
]
export const AUTO_TODAY = 38
export const ARCHIVE = {
  total: 3340,
  senders: [
    { id: 'a2', from: 'แจ้งเตือนจากบริการ 37 ราย', kind: 'แจ้งเตือน', n: 618, unread: 618, keep: 41 },
    { id: 'a3', from: 'โฆษณาจากร้านค้า 22 ราย', kind: 'โฆษณา', n: 253, unread: 253, keep: 0 },
    { id: 'a1', from: 'LinkedIn', kind: 'แจ้งเตือนงาน', n: 214, unread: 214, keep: 0 },
    { id: 'a4', from: 'จดหมายข่าว 12 ราย', kind: 'จดหมายข่าว', n: 140, unread: 96, keep: 0 },
    { id: 'a5', from: 'บัตรเครดิต', kind: 'โฆษณา', n: 88, unread: 80, keep: 6 },
  ],
  guard: 'ใบเสร็จ ภาษี โอนเงิน ธนาคาร หน่วยราชการ และคนที่เคยตอบ',
  guarded: 47,
  done: { n: 577, from: 'แจ้งเตือนจากบริการ 37 ราย' },
}
export const BOX_OF: Record<string, string> = { a2: 'user1@example.com · user2@example.com', a3: 'user1@example.com', a1: 'user1@example.com · user2@example.com · user3@example.com', a4: 'user1@example.com', a5: 'user1@example.com' }
