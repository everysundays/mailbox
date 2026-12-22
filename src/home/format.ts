import { DISPLAY_LOCALE, DISPLAY_TIME_ZONE } from "@/config"
import type { Account } from "@/mail/source"

const WEEKDAY_MARK = "."

function partOf(date: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, { ...options, timeZone: DISPLAY_TIME_ZONE }).format(date)
}

export function formatDate(date: Date): string {
  return partOf(date, { day: "numeric", month: "short" })
}

export function formatMailDate(date: Date, today = new Date()): string {
  const year = { year: "2-digit" } as const
  if (partOf(date, year) === partOf(today, year)) return formatDate(date)
  return partOf(date, { day: "numeric", month: "short", ...year })
}

export function formatDay(date: Date): string {
  const weekday = partOf(date, { weekday: "narrow" })
  return `${weekday}${WEEKDAY_MARK} ${formatDate(date)}`
}

function pickerPartOf(date: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, options).format(date)
}

export function formatPickerWeekday(date: Date): string {
  return pickerPartOf(date, { weekday: "narrow" })
}

export function formatPickerMonth(date: Date): string {
  return pickerPartOf(date, { month: "long", year: "numeric" })
}

export function formatPickerDay(date: Date): string {
  return pickerPartOf(date, { dateStyle: "full" })
}

export function formatCount(n: number): string {
  return n.toLocaleString(DISPLAY_LOCALE)
}

export function countAccounts(accounts: Array<Account>) {
  return {
    live: accounts.filter((a) => a.state === "ok").length,
    quiet: accounts.filter((a) => a.state === "quiet").length,
    needsLogin: accounts.filter((a) => a.state === "needs_login"),
  }
}
