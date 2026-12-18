export const FINANCE_COPY = {
  title: "เอกสารการเงิน",
  back: "ย้อน",
  mustLook: "ต้องดู",
  latest: (parts: ReadonlyArray<string>) => `ล่าสุด ${parts.join(" · ")}`,
  searchAll: "ค้นร้าน ผู้ส่ง หรือจำนวนเงิน",
  searchKind: (kind: string) => `ค้นใน${kind}`,
  kindTitle: (kind: string, count: string) => `${kind} ${count}`,
  openInGmail: "ดูใน Gmail",
  searchGmail: "ไม่พบที่หา? ค้นใน Gmail ด้วยคำเดิม",
  separator: " · ",
} as const
