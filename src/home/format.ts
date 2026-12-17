import { DISPLAY_LOCALE, DISPLAY_TIME_ZONE } from "@/config"
import type { Account } from "@/mail/source"

export function formatDay(date: Date): string {
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: DISPLAY_TIME_ZONE,
  }).format(date)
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
