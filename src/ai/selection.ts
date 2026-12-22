import type { AccountDeps } from "@/gmail/accounts"
import { SENT_LABEL, TRASH_LABEL } from "@/gmail/message"
import type { StoredMessage } from "@/gmail/store"
import { DAY_MS } from "@/mail/gmail-source"

export function isLive(message: StoredMessage) {
  return (
    !message.labels.includes(TRASH_LABEL) &&
    !message.labels.includes(SENT_LABEL)
  )
}

export function recentSince(deps: AccountDeps) {
  return (deps.now ?? Date.now)() - deps.config.recentDays * DAY_MS
}

export function inTurns<T>(queues: Array<Array<T>>): Array<T> {
  const turns = queues.reduce((most, queue) => Math.max(most, queue.length), 0)
  return Array.from({ length: turns }).flatMap((_, turn) =>
    queues.flatMap((queue) => queue.slice(turn, turn + 1))
  )
}
