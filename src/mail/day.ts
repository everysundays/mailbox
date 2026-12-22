import { DISPLAY_TIME_ZONE } from "@/config"

const DAY = /^\d{4}-\d{2}-\d{2}$/

const THAI_CALENDAR_DAY = new Intl.DateTimeFormat("en-US", {
  calendar: "gregory",
  numberingSystem: "latn",
  timeZone: DISPLAY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

export function thaiDay(time: number) {
  const parts = THAI_CALENDAR_DAY.formatToParts(time)
  return (["year", "month", "day"] as const)
    .map((wanted) => parts.find(({ type }) => type === wanted)?.value)
    .join("-")
}

export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !DAY.test(value)) return false
  const time = Date.parse(`${value}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value)
}

export function dayAfter(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)
}

export function toPickerDate(day: string) {
  const [year, month, date] = day.split("-").map(Number)
  return new Date(year, month - 1, date)
}

export function fromPickerDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0")
  return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, "0")}`
}
