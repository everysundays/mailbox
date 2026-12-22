import { isDay, thaiDay } from "@/mail/day"

export function checkReturnDay(day: string, now: number) {
  if (!isDay(day) || day <= thaiDay(now)) {
    throw new Error(`a mail can only be put off to a day after today, not to "${day}"`)
  }
}

export function isOnPage(mailDate: number, returnDay: string | undefined, since: number, now: number) {
  if (returnDay === undefined) return mailDate >= since
  return returnDay <= thaiDay(now) && returnDay >= thaiDay(since)
}
