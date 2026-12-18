import { ARCHIVE_COPY } from "@/archive/copy"
import { FINANCE_COPY } from "@/finance/copy"

export const NAV_COPY = {
  label: "เมนูหลัก",
  home: "หน้าแรก",
  archive: ARCHIVE_COPY.title,
  finance: FINANCE_COPY.title,
} as const
