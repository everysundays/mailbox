export const DAY = 'พฤ. 17 ธ.ค.'
export type Way = 'one-click' | 'mail' | 'link' | 'none'
export const WAY: Record<Way, string> = { 'one-click': 'เลิกรับได้ทันที', mail: 'ส่งเมลเลิกรับ', link: 'ต้องเปิดลิงก์เอง', none: 'เลิกรับเองไม่ได้' }
export const SENDERS = [
  { id: 's1', from: 'LinkedIn', kind: 'แจ้งเตือนงาน', n: 11, boxes: [
    { box: 'ส่วนตัว', way: 'one-click' as Way, done: false },
    { box: 'บริษัท', way: 'one-click' as Way, done: false },
    { box: 'งานออกแบบ', way: 'mail' as Way, done: false },
  ] },
  { id: 's2', from: 'จดหมายข่าวดีไซน์', kind: 'จดหมายข่าว', n: 2, boxes: [
    { box: 'ส่วนตัว', way: 'one-click' as Way, done: true },
  ] },
  { id: 's3', from: 'บัตรเครดิต', kind: 'โฆษณา', n: 4, boxes: [
    { box: 'ส่วนตัว', way: 'none' as Way, done: false },
  ] },
]
export const ARCHIVE = [
  { id: 'a1', from: 'โฆษณาจากร้านค้า 22 ราย', kind: 'โฆษณา', n: 253, can: 17, boxes: 2 },
  { id: 'a2', from: 'LinkedIn', kind: 'แจ้งเตือนงาน', n: 214, can: 1, boxes: 3 },
  { id: 'a3', from: 'จดหมายข่าว 12 ราย', kind: 'จดหมายข่าว', n: 140, can: 12, boxes: 2 },
]
