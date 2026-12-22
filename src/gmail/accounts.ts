import { existsSync, rmSync } from "node:fs"
import type { GmailApi } from "./api"
import type { GmailConfig } from "./config"
import { authFailureReason, causeChain } from "./errors"
import { removeLegacyFile } from "./legacy"
import type { OAuthClient } from "./oauth"
import type { FetchLimits, Pause } from "./pace"
import { paceOnly } from "./pace"
import type { AccountStore } from "./store"
import { AccountStore as Store, removeStore } from "./store"
import type { MissingResult, SyncResult } from "./sync"
import { fetchMissing, fetchQueued, syncMessages } from "./sync"
import type { StoredTokens } from "./tokens"
import {
  accountIdFor,
  listAccountIds,
  loadAccountFile,
  saveAccountFile,
  tokenFilePath,
} from "./tokens"

const RELIST_MS = 24 * 60 * 60 * 1000

export type GmailApiFactory = (tokens: StoredTokens) => GmailApi

export interface AccountDeps {
  config: GmailConfig
  apiFor: GmailApiFactory
  now?: () => number
  pause?: Pause
}

export interface OlderMail {
  queueLeft: number
  missing?: MissingResult
}

export async function connectAccount(
  deps: AccountDeps,
  oauth: OAuthClient,
  code: string
) {
  const tokens = await oauth.exchangeCode(code)
  const { emailAddress } = await deps.apiFor(tokens).getProfile()
  if (!emailAddress)
    throw new Error("Google did not return the account address")
  const accountId = accountIdFor(emailAddress)
  saveAccountFile(
    deps.config.accountsDir,
    { accountId, emailAddress, tokens },
    (deps.now ?? Date.now)()
  )
  return accountId
}

async function syncWithStore(
  deps: AccountDeps,
  store: AccountStore,
  tokens: StoredTokens,
  limits: FetchLimits
): Promise<SyncResult | undefined> {
  const now = deps.now ?? Date.now
  try {
    const result = await syncMessages(deps.apiFor(tokens), store, limits)
    store.setAuthError(undefined)
    store.setSyncError(undefined)
    store.setLastSyncAt(now())
    return result
  } catch (error) {
    const reason =
      authFailureReason(error) ?? authFailureReason((error as Error).cause)
    if (!reason) {
      store.setSyncError(causeChain(error))
      throw error
    }
    store.setAuthError(reason)
    return undefined
  }
}

function openConnectedStore(config: GmailConfig, accountId: string) {
  const store = new Store(config.dataDir, accountId)
  if (existsSync(tokenFilePath(config.accountsDir, accountId))) return store
  store.close()
  removeStore(config.dataDir, accountId)
  throw new Error(`account ${accountId} was removed before its sync began`)
}

export async function syncAccount(
  deps: AccountDeps,
  accountId: string,
  limits: FetchLimits = paceOnly(deps)
) {
  const { tokens } = loadAccountFile(deps.config.accountsDir, accountId)
  const store = openConnectedStore(deps.config, accountId)
  try {
    return await syncWithStore(deps, store, tokens, limits)
  } catch (error) {
    throw new Error(`Sync failed for account ${accountId}`, { cause: error })
  } finally {
    store.close()
  }
}

function isListingDue(store: AccountStore, now: number) {
  const allFetchedAt = store.allFetchedAt()
  return allFetchedAt === undefined || now - allFetchedAt >= RELIST_MS
}

export async function fetchOlderMail(
  deps: AccountDeps,
  accountId: string,
  limits: FetchLimits
): Promise<OlderMail> {
  const now = deps.now ?? Date.now
  const { tokens } = loadAccountFile(deps.config.accountsDir, accountId)
  const store = openConnectedStore(deps.config, accountId)
  try {
    const api = deps.apiFor(tokens)
    if (store.queuedIds().length > 0) await fetchQueued(api, store, limits)
    if (limits.isOver() || !isListingDue(store, now()))
      return { queueLeft: store.queuedIds().length }
    const missing = await fetchMissing(api, store, limits)
    if (missing.left === 0) store.setAllFetchedAt(now())
    return { queueLeft: store.queuedIds().length, missing }
  } catch (error) {
    throw new Error(`Older mail of account ${accountId} not fetched`, {
      cause: error,
    })
  } finally {
    store.close()
  }
}

export function removeAccountFiles(config: GmailConfig, accountId: string) {
  if (!listAccountIds(config.accountsDir).includes(accountId)) {
    throw new Error(`No connected account ${accountId}`)
  }
  removeLegacyFile(config.dataDir, accountId)
  rmSync(tokenFilePath(config.accountsDir, accountId))
  removeStore(config.dataDir, accountId)
}
