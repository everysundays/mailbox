import type { AccountStore, StoredMessage } from "./store"

const MOVED_PREFIX = "moved:"

export type MoveEffect = "trash" | "archive" | "undo"

export interface Move {
  message: StoredMessage
  effect: MoveEffect
  before: string | undefined
  save: (store: AccountStore, message: StoredMessage) => void
}

export function lastMove(store: AccountStore, id: string) {
  return store.readMeta(`${MOVED_PREFIX}${id}`)
}

export function saveMove(store: AccountStore, { message, effect, before, save }: Move) {
  return store.write(() => {
    const last = lastMove(store, message.id)
    const [effectOfLast, count = "0"] = (last ?? "").split(":")
    if (last !== before && effectOfLast === effect) return false
    save(store, message)
    store.writeMeta(`${MOVED_PREFIX}${message.id}`, `${effect}:${Number(count) + 1}`)
    return true
  })
}
