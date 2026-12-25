import { INBOX_LABEL, TRASH_LABEL } from "./message"
import type { AccountStore, StoredMessage } from "./store"

const MOVED_PREFIX = "moved:"

export type MoveEffect = "trash" | "archive" | "undo"

interface LastMove {
  effect: string
  count: number
}

export interface HeldMail {
  message: StoredMessage
  last: LastMove
}

export interface Move extends HeldMail {
  effect: MoveEffect
  save: (store: AccountStore, message: StoredMessage) => void
}

const IS_DONE: Record<MoveEffect, (labels: Array<string>) => boolean> = {
  trash: (labels) => labels.includes(TRASH_LABEL),
  archive: (labels) => !labels.includes(TRASH_LABEL) && !labels.includes(INBOX_LABEL),
  undo: (labels) => !labels.includes(TRASH_LABEL) && labels.includes(INBOX_LABEL),
}

function lastMove(store: AccountStore, id: string): LastMove {
  const [effect, count = "0"] = (store.readMeta(`${MOVED_PREFIX}${id}`) ?? "").split(":")
  return { effect, count: Number(count) }
}

export function holdMail(store: AccountStore, message: StoredMessage): HeldMail {
  return { message, last: lastMove(store, message.id) }
}

export function saveMove(store: AccountStore, { message, last, effect, save }: Move) {
  return store.write(() => {
    const now = lastMove(store, message.id)
    const wasDone = now.count === last.count && IS_DONE[effect](message.labels)
    const wasDoneMeanwhile = now.count === last.count + 1
    if (now.effect === effect && (wasDone || wasDoneMeanwhile)) return false
    save(store, message)
    store.writeMeta(`${MOVED_PREFIX}${message.id}`, `${effect}:${now.count + 1}`)
    return true
  })
}
