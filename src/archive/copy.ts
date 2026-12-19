export const ARCHIVE_COPY = {
  guardLine: (guarded: string) =>
    `เรียงผู้ส่งตามจำนวน · กันไว้ไม่ลบ: ใบเสร็จ ภาษี โอนเงิน ธนาคาร หน่วยราชการ และคนที่เคยตอบ · กันแล้ว ${guarded} ฉบับ`,
  unit: "ฉบับ",
  meta: (kind: string, unread: string) => `${kind} · ยังไม่อ่าน ${unread}`,
  kept: (kept: string) => ` · กันไว้ ${kept}`,
  trash: (n: string) => `ลบ ${n} + ลบเสมอ`,
  trashUnsubscribe: (n: string) => `ลบ ${n} + เลิกรับ`,
  preview: "ดูก่อน",
  skip: "ข้าม",
  done: (name: string, n: string) => `ลบ ${name} ${n} ฉบับ + ลบเสมอ`,
  doneUnsubscribe: (name: string, n: string, accounts: number) => `ลบ ${name} ${n} ฉบับ + เลิกรับ ${accounts} บัญชี`,
  undo: "ย้อน",
  accountSeparator: " · ",
} as const
