import type { AccountStore } from "./store"

const ATTEMPT_PREFIX = "sending:"

export function sentBeforeAttempt(store: AccountStore, mailId: string) {
  const saved = store.metaByPrefix(ATTEMPT_PREFIX).get(mailId)
  return saved === undefined ? undefined : (JSON.parse(saved) as Array<string>)
}

export function rememberAttempt(store: AccountStore, mailId: string, sentBefore: Array<string>) {
  if (sentBeforeAttempt(store, mailId)) return
  store.writeMeta(`${ATTEMPT_PREFIX}${mailId}`, JSON.stringify(sentBefore))
}

export function forgetAttempt(store: AccountStore, mailId: string) {
  store.writeMeta(`${ATTEMPT_PREFIX}${mailId}`, undefined)
}
