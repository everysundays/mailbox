import type { AccountState } from "@/mail/source"

export const SETTINGS_COPY = {
  title: "ตั้งค่า",
  accountsTitle: (n: number) => `บัญชีเมล ${n}`,
  addAccount: "เพิ่มบัญชีเมล",
  signs: { ok: "●", quiet: "○", needs_login: "!" } satisfies Record<AccountState, string>,
  states: { ok: "ใช้อยู่", quiet: "เงียบ", needs_login: "หลุดล็อกอิน" } satisfies Record<AccountState, string>,
  syncing: "กำลังดึงเมล",
  remove: "เอาออก",
  login: "ล็อกอิน",
  removeTitle: (address: string) => `เอา ${address} ออกจาก mailbox?`,
  removeNote: "mailbox จะเลิกดึงเมลบัญชีนี้ เมลใน Gmail ยังอยู่ครบ",
  cancel: "ยกเลิก",
} as const
