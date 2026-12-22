import { existsSync, rmSync } from "node:fs"
import type { GmailApi } from "./api"
import type { GmailConfig } from "./config"
import { authFailureReason, causeChain } from "./errors"
import { removeLegacyFile } from "./legacy"
import type { OAuthClient } from "./oauth"
import type { AccountStore } from "./store"
import { AccountStore as Store, removeStore } from "./store"
import type { SyncResult } from "./sync"
import { syncMessages } from "./sync"
import type { StoredTokens } from "./tokens"
import {
  accountIdFor,
  listAccountIds,
  loadAccountFile,
  saveAccountFile,
  tokenFilePath,
} from "./tokens"

export type GmailApiFactory = (tokens: StoredTokens) => GmailApi

export interface AccountDeps {
  config: GmailConfig
  apiFor: GmailApiFactory
  now?: () => number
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
  tokens: StoredTokens
): Promise<SyncResult | undefined> {
  const now = deps.now ?? Date.now
  try {
    const result = await syncMessages(
      deps.apiFor(tokens),
      store,
      deps.config.fullSyncLimit
    )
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

export async function syncAccount(deps: AccountDeps, accountId: string) {
  const { tokens } = loadAccountFile(deps.config.accountsDir, accountId)
  const store = openConnectedStore(deps.config, accountId)
  try {
    return await syncWithStore(deps, store, tokens)
  } catch (error) {
    throw new Error(`Sync failed for account ${accountId}`, { cause: error })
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
