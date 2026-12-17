export const DAY = 'พฤ. 17 ธ.ค.'
export const TOTAL = 23
export const OFF = { box: 'Outlook งาน', why: 'ต้องล็อกอินใหม่' }
export const PEOPLE = [
  { id: 'p1', from: 'คุณนิด', who: 'ลูกค้า', box: 'บริษัท', ask: 'ขอเลื่อนนัดคุยงานจากจันทร์เป็นพุธ 14:00', due: 'ตอบวันนี้', draft: 'พุธ 14:00 ได้ครับ เจอกันที่เดิมนะครับ' },
  { id: 'p2', from: 'คุณต้น', who: 'ทีมงาน', box: 'งานออกแบบ', ask: 'ส่งแบบหน้าแรกรอบ 2 ขอความเห็นก่อนศุกร์', due: 'ศุกร์ 12:00', draft: 'ขอดูคืนนี้ แล้วตอบพรุ่งนี้เช้าครับ' },
  { id: 'p3', from: 'พี่แอน', who: 'ครอบครัว', box: 'ส่วนตัว', ask: 'ชวนกินข้าวเย็นเสาร์หน้า', draft: 'ไปครับ กี่โมงดี' },
]
export const FACTS = [
  { id: 'f1', from: 'ธนาคาร', fact: 'โอนเข้า 12,000 บาท', look: false },
  { id: 'f2', from: 'ระบบ deploy', fact: 'deploy เว็บบริษัทไม่ผ่าน', look: true },
  { id: 'f3', from: 'ขนส่งพัสดุ', fact: 'พัสดุถึงวันนี้ก่อน 18:00', look: false },
]
export type Rule = 'keep' | 'drop' | 'look'
export const RULES: { v: Rule; t: string }[] = [
  { v: 'keep', t: 'เก็บเสมอ' },
  { v: 'look', t: 'ให้ดู' },
  { v: 'drop', t: 'ลบเสมอ' },
]
export const SENDERS = [
  { id: 's1', from: 'ร้านออนไลน์', kind: 'โฆษณา', n: 6, last: 'โปรลดราคากลางเดือน', rule: 'drop' as Rule, mails: ['โปรลดราคากลางเดือน', 'คูปองส่งฟรีหมดอายุพรุ่งนี้', 'สินค้าที่คุณดูลดราคา'] },
  { id: 's2', from: 'เว็บหางาน', kind: 'แจ้งเตือน', n: 5, last: 'งานใหม่ที่ตรงกับคุณ 12 ตำแหน่ง', rule: 'drop' as Rule, mails: [] },
  { id: 's3', from: 'จดหมายข่าวดีไซน์', kind: 'จดหมายข่าว', n: 2, last: 'สรุปเครื่องมือออกแบบใหม่ประจำสัปดาห์', rule: 'keep' as Rule, mails: [] },
  { id: 's4', from: 'แอปเพลง', kind: 'แจ้งเตือน', n: 4, last: 'เพลย์ลิสต์ประจำสัปดาห์ของคุณ', rule: undefined as Rule | undefined, mails: [] },
]
export const REMEMBERED = { senders: 12, mails: 41 }
