import type { FailReason, UnsubscribeWay } from "@/unsubscribe/model"

const META_SEPARATOR = " · "

const accounts = (n: number) => `ส่งเข้า ${n} บัญชี`

const WAYS: Record<UnsubscribeWay, string> = {
  "one-click": "เลิกรับได้ทันที",
  mail: "ส่งเมลเลิกรับ",
  link: "ต้องเปิดลิงก์เอง",
  none: "เลิกรับเองไม่ได้",
}

const REASONS: Record<FailReason, string> = {
  guarded: "ผู้ส่งในกลุ่มที่กันไว้",
  "no-way": "ผู้ส่งไม่มีทางให้ยกเลิก",
  "unsafe-url": "ลิงก์ยกเลิกไม่ปลอดภัย",
  "blocked-host": "ลิงก์ยกเลิกไม่ปลอดภัย",
  redirect: "ผู้ส่งพาไปหน้าอื่น",
  "http-status": "ผู้ส่งตอบว่าไม่สำเร็จ",
  timeout: "ผู้ส่งไม่ตอบ",
  network: "ต่อผู้ส่งไม่ได้",
}

export const UNSUBSCRIBE_COPY = {
  withAccounts: (meta: string, n: number) => [meta, accounts(n)].filter(Boolean).join(META_SEPARATOR),
  done: "เลิกรับแล้ว",
  ways: WAYS,
  reasons: REASONS,
  byMail: "ต้องส่งเมลขอยกเลิกเอง",
  byLink: WAYS.link,
  notSaved: (name: string) => `บันทึก ${name} ไม่สำเร็จ`,
  failed: (name: string) => `ยกเลิกการรับ ${name} ไม่สำเร็จ`,
  partly: (name: string, done: number, all: number) => `ยกเลิกการรับ ${name} ได้ ${done} จาก ${all} บัญชี`,
  reasonLine: (account: string, reason: string) => `${account}: ${reason}`,
  stillDropped: "เมลที่ยังส่งมาจะลงถังขยะเอง",
} as const
