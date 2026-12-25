import { TRASH_LABEL } from "./message"
import type { AccountStore, StoredMessage } from "./store"

const TRASHED_PREFIX = "trashed:"
const TRASHED = "1"
const EMPTIED = "emptied"

export function trashedOnce(store: AccountStore): Set<string> {
  return new Set(store.metaByPrefix(TRASHED_PREFIX).keys())
}

export function rememberTrashed(store: AccountStore, id: string) {
  store.writeMeta(`${TRASHED_PREFIX}${id}`, TRASHED)
}

export function rememberAllTrashed(store: AccountStore, messages: StoredMessage[]) {
  const known = trashedOnce(store)
  messages
    .filter((message) => message.labels.includes(TRASH_LABEL) && !known.has(message.id))
    .forEach((message) => rememberTrashed(store, message.id))
}

export function saveTrashed(store: AccountStore, message: StoredMessage) {
  store.upsertMessage({ ...message, labels: [...message.labels, TRASH_LABEL] })
  rememberTrashed(store, message.id)
}

export function saveEmptied(store: AccountStore, message: StoredMessage) {
  const key = `${TRASHED_PREFIX}${message.id}`
  store.upsertMessage({ ...message, labels: [...message.labels, TRASH_LABEL] })
  if (store.readMeta(key) === undefined) store.writeMeta(key, EMPTIED)
}

export function forgetEmptied(store: AccountStore, id: string) {
  const key = `${TRASHED_PREFIX}${id}`
  if (store.readMeta(key) === EMPTIED) store.writeMeta(key, undefined)
}
