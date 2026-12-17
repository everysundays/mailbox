export const FINANCE_COPY = {
  title: "เอกสารการเงิน",
  back: "ย้อน",
  mustLook: "ต้องดู",
  latest: (fact: string) => `ล่าสุด ${fact}`,
  searchAll: "ค้นร้าน ผู้ส่ง หรือจำนวนเงิน",
  searchKind: (kind: string) => `ค้นใน${kind}`,
  kindTitle: (kind: string, count: string) => `${kind} ${count}`,
  openInGmail: "ดูใน Gmail",
  searchGmail: "ไม่พบที่หา? ค้นใน Gmail ด้วยคำเดิม",
  separator: " · ",
} as const
