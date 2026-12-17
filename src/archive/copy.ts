export const ARCHIVE_COPY = {
  title: "ล้าง archive",
  subtitle: (total: string) => `${total} ฉบับ · เรียงผู้ส่งตามจำนวน`,
  guard: (guarded: string) =>
    `กันไว้ไม่ลบ: ใบเสร็จ ภาษี โอนเงิน ธนาคาร หน่วยราชการ และคนที่เคยตอบ · กันแล้ว ${guarded} ฉบับ`,
  unit: "ฉบับ",
  meta: (kind: string, unread: string) => `${kind} · ยังไม่อ่าน ${unread}`,
  kept: (kept: string) => ` · กันไว้ ${kept}`,
  trash: (n: string) => `ลบ ${n} + ลบเสมอ`,
  preview: "ดูก่อน",
  skip: "ข้าม",
  done: (name: string, n: string) => `ลบ ${name} ${n} ฉบับ + ลบเสมอ`,
  undo: "ย้อน",
  accountSeparator: " · ",
} as const
