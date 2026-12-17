export type Choice = 'reply' | 'later' | 'archive' | 'delete'
export type Mail = { id: string; group: 'reply' | 'ack' | 'skip'; from: string; who?: string; box: string; summary: string; due?: string; choice?: Choice; draft?: string }

export const DAY = 'พฤ. 17 ธ.ค.'
export const BOXES = [
  { name: 'ส่วนตัว', n: 8 },
  { name: 'บริษัท', n: 7 },
  { name: 'งานออกแบบ', n: 5 },
  { name: 'ร้าน', n: 3 },
  { name: 'Outlook งาน', n: 0, off: 'ต้องล็อกอินใหม่' },
]
export const CHOICES: { v: Choice; t: string }[] = [
  { v: 'reply', t: 'ตอบ' },
  { v: 'later', t: 'ยัง' },
  { v: 'archive', t: 'เก็บ' },
  { v: 'delete', t: 'ลบ' },
]
export const MAILS: Mail[] = [
  { id: 'm1', group: 'reply', from: 'คุณนิด', who: 'ลูกค้า', box: 'บริษัท', summary: 'ขอเลื่อนนัดคุยงานจากวันจันทร์เป็นวันพุธ 14:00', due: 'ตอบภายในวันนี้', choice: 'reply', draft: 'พุธ 14:00 ได้ครับ' },
  { id: 'm2', group: 'reply', from: 'คุณต้น', who: 'ทีมงาน', box: 'งานออกแบบ', summary: 'ส่งแบบหน้าแรกรอบ 2 มาให้ดู ขอความเห็นก่อนศุกร์', due: 'ศุกร์ 12:00' },
  { id: 'm3', group: 'reply', from: 'พี่แอน', who: 'ครอบครัว', box: 'ส่วนตัว', summary: 'ชวนกินข้าวเย็นเสาร์หน้า ไม่รีบตอบ' },
  { id: 'm4', group: 'ack', from: 'ธนาคาร', box: 'บริษัท', summary: 'โอนเงินเข้าบัญชี 12,000 บาท สำเร็จ', choice: 'archive' },
  { id: 'm5', group: 'ack', from: 'ระบบ deploy', box: 'บริษัท', summary: 'deploy เว็บบริษัทไม่ผ่าน build error', due: 'ดูวันนี้' },
  { id: 'm6', group: 'ack', from: 'ขนส่งพัสดุ', box: 'ร้าน', summary: 'พัสดุจะถึงวันนี้ก่อน 18:00' },
  { id: 'm7', group: 'skip', from: 'จดหมายข่าวดีไซน์', box: 'งานออกแบบ', summary: 'สรุปเครื่องมือออกแบบใหม่ประจำสัปดาห์' },
  { id: 'm8', group: 'skip', from: 'ร้านออนไลน์', box: 'ส่วนตัว', summary: 'โปรลดราคากลางเดือน', choice: 'delete' },
]
export const GROUPS = [
  { g: 'reply' as const, t: 'ต้องตอบ', n: 3 },
  { g: 'ack' as const, t: 'รับทราบ', n: 9 },
  { g: 'skip' as const, t: 'ไม่ต้องอ่าน', n: 11 },
]
export const TOTAL = 23
