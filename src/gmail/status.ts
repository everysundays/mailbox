import type { GmailConfig } from "./config"
import { listAccountIds } from "./tokens"
import type { AccountStore } from "./store"
import { movedAccounts, withStore } from "./store"

const UNREADABLE_REASON = "Its stored mail cannot be read"
const DAY_MS = 24 * 60 * 60 * 1000

export type AccountState = "ok" | "quiet" | "needs_login"

export interface AccountStatus {
  accountId: string
  state: AccountState
  reason: string
  syncing: boolean
  lastSyncAt?: number
  newestMessageAt?: number
}

export function statusFromStore(
  accountId: string,
  store: AccountStore,
  quietDays: number,
  now: number
): AccountStatus {
  const lastSyncAt = store.lastSyncAt()
  const newestMessageAt = store.newestMessageDate()
  const authError = store.authError()
  const base = { accountId, lastSyncAt, newestMessageAt, syncing: lastSyncAt === undefined && !authError && !store.syncError() }
  if (authError) return { ...base, state: "needs_login", reason: authError }
  if (lastSyncAt === undefined) {
    return { ...base, state: "quiet", reason: "Not synced yet" }
  }
  const quietSince = now - quietDays * DAY_MS
  if (newestMessageAt === undefined || newestMessageAt < quietSince) {
    return {
      ...base,
      state: "quiet",
      reason: `No new mail in ${quietDays} days`,
    }
  }
  return { ...base, state: "ok", reason: "Synced" }
}

export function accountStatus(
  config: GmailConfig,
  accountId: string,
  now = Date.now()
): AccountStatus {
  if (movedAccounts(config.dataDir, [accountId]).length === 0)
    return { accountId, state: "quiet", reason: UNREADABLE_REASON, syncing: false }
  return withStore(config.dataDir, accountId, (store) =>
    statusFromStore(accountId, store, config.quietDays, now)
  )
}

export function accountStatuses(config: GmailConfig, now = Date.now()) {
  return listAccountIds(config.accountsDir).map((accountId) =>
    accountStatus(config, accountId, now)
  )
}
