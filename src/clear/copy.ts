export const CLEAR_COPY = {
  title: "เคลียร์",
  views: {
    archive: (n: string) => `ล้าง archive ${n}`,
    money: (n: string) => `เอกสารการเงิน ${n}`,
  },
} as const
