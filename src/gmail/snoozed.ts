import type { AccountStore } from "./store"

const SNOOZED_PREFIX = "snoozed:"

export function rememberReturnDay(store: AccountStore, messageId: string, day: string) {
  store.writeMeta(`${SNOOZED_PREFIX}${messageId}`, day)
}

export function returnDays(store: AccountStore): Map<string, string> {
  return store.metaByPrefix(SNOOZED_PREFIX)
}
