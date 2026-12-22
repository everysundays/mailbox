import { setTimeout as sleep } from "node:timers/promises"

const MINUTE_MS = 60_000
const GMAIL_UNITS_PER_MINUTE = 6000
const UNITS_PER_MAIL = 20
const FETCH_SHARE = 0.5

export const MAILS_PER_MINUTE =
  (GMAIL_UNITS_PER_MINUTE * FETCH_SHARE) / UNITS_PER_MAIL

export type Pause = (ms: number) => Promise<unknown>

export interface FetchLimits {
  waitTurn: () => Promise<boolean>
  isOver: () => boolean
}

export interface Clock {
  now?: () => number
  pause?: Pause
}

export type Pace = (until: number) => Promise<boolean>

export function createPace({ now = Date.now, pause = sleep }: Clock): Pace {
  const starts: number[] = []
  return async (until) => {
    const wait =
      starts.length < MAILS_PER_MINUTE
        ? 0
        : Math.max(0, starts[0] + MINUTE_MS - now())
    if (now() + wait >= until) return false
    if (wait > 0) await pause(wait)
    if (starts.length === MAILS_PER_MINUTE) starts.shift()
    starts.push(now())
    return true
  }
}

export function limitsUntil(
  pace: Pace,
  until: number,
  now: () => number = Date.now
): FetchLimits {
  return { waitTurn: () => pace(until), isOver: () => now() >= until }
}

export function paceOnly(clock: Clock): FetchLimits {
  return limitsUntil(createPace(clock), Infinity, clock.now)
}
