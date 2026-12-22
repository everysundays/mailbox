import { setTimeout as sleep } from "node:timers/promises"

const MINUTE_MS = 60_000
const GMAIL_UNITS_PER_MINUTE = 6000
const UNITS_PER_MAIL = 20
const FETCH_SHARE = 0.5

export const MAILS_PER_MINUTE =
  (GMAIL_UNITS_PER_MINUTE * FETCH_SHARE) / UNITS_PER_MAIL

export type Pause = (ms: number) => Promise<unknown>

export interface FetchLimits {
  waitTurn: () => Promise<void>
  isOver: () => boolean
}

export interface Clock {
  now?: () => number
  pause?: Pause
}

export function createPace({ now = Date.now, pause = sleep }: Clock) {
  const starts: number[] = []
  return async () => {
    const oldest = starts.length < MAILS_PER_MINUTE ? undefined : starts.shift()
    const wait = oldest === undefined ? 0 : oldest + MINUTE_MS - now()
    if (wait > 0) await pause(wait)
    starts.push(now())
  }
}

export function limitsUntil(
  waitTurn: FetchLimits["waitTurn"],
  until: number,
  now: () => number = Date.now
): FetchLimits {
  return { waitTurn, isOver: () => now() >= until }
}

export function paceOnly(clock: Clock): FetchLimits {
  return { waitTurn: createPace(clock), isOver: () => false }
}
