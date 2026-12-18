import type { FailReason, UnsubscribeWay } from "@/unsubscribe/model"

const META_SEPARATOR = " · "

const accounts = (n: number) => `ส่งเข้า ${n} บัญชี`

const WAYS: Record<UnsubscribeWay, string> = {
  "one-click": "เลิกรับได้ทันที",
  mail: "ส่งเมลเลิกรับ",
  link: "ต้องเปิดลิงก์เอง",
  none: "เลิกรับเองไม่ได้",
}

const WAITING: Record<UnsubscribeWay, string> = {
  ...WAYS,
  mail: "ส่งเมลเลิกรับแล้ว รอผู้ส่งยืนยัน",
}

const REASONS: Record<FailReason, string> = {
  guarded: "ผู้ส่งในกลุ่มที่กันไว้",
  "no-way": "เลิกรับเองไม่ได้",
  "unsafe-url": "ลิงก์เลิกรับไม่ปลอดภัย",
  "blocked-host": "ลิงก์เลิกรับไม่ปลอดภัย",
  redirect: "ผู้ส่งพาไปหน้าอื่น",
  "http-status": "ผู้ส่งตอบว่าไม่สำเร็จ",
  timeout: "ผู้ส่งไม่ตอบ",
  network: "ต่อผู้ส่งไม่ได้",
}

export const UNSUBSCRIBE_COPY = {
  withAccounts: (meta: string, n: number) => [meta, accounts(n)].filter(Boolean).join(META_SEPARATOR),
  button: "เลิกรับ",
  done: "เลิกรับแล้ว",
  noWay: WAYS.none,
  ways: WAYS,
  sheetTitle: (name: string) => `เลิกรับ ${name}`,
  sheetNote: (n: number) => `${accounts(n)} เลือกบัญชีที่จะเลิกรับ`,
  dropAfter: "ลบเสมอ เมลที่ยังส่งมา",
  submit: (n: number) => `เลิกรับ ${n} บัญชี`,
  running: "กำลังเลิกรับ",
  resultTitle: (name: string, n: number) => `เลิกรับ ${name} แล้ว ${n} บัญชี`,
  waiting: (account: string, way: UnsubscribeWay) => `${account}: ${WAITING[way]}`,
  failed: (account: string, reason: FailReason) => `${account}: ไม่สำเร็จ ${REASONS[reason]}`,
  dropOn: `${META_SEPARATOR}ลบเสมอเปิดอยู่`,
} as const
