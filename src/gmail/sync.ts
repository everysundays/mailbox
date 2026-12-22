import type { GmailApi } from "./api"
import { isNotFound } from "./errors"
import type { AccountStore } from "./store"
import { toStoredMessage } from "./store"

export type SyncKind = "full" | "incremental"

export interface SyncResult {
  kind: SyncKind
  fetched: number
  deleted: number
}

async function collectMessageIds(api: GmailApi, limit: number) {
  const ids: string[] = []
  let pageToken: string | undefined
  do {
    const page = await api.listMessageIds(pageToken)
    ids.push(...page.ids)
    pageToken = page.nextPageToken
  } while (pageToken && ids.length < limit)
  return ids.slice(0, limit)
}

async function fetchMessage(api: GmailApi, id: string) {
  try {
    return await api.getMessage(id)
  } catch (error) {
    if (isNotFound(error)) return undefined
    throw new Error(`Cannot fetch message ${id}`, { cause: error })
  }
}

async function storeMessages(
  api: GmailApi,
  store: AccountStore,
  ids: string[]
) {
  let fetched = 0
  let deleted = 0
  for (const id of new Set(ids)) {
    const message = await fetchMessage(api, id)
    if (!message) {
      store.deleteMessage(id)
      deleted += 1
      continue
    }
    store.saveFetched(toStoredMessage(message))
    fetched += 1
  }
  return { fetched, deleted }
}

async function fetchQueued(
  api: GmailApi,
  store: AccountStore
): Promise<SyncResult> {
  let fetched = 0
  for (const id of store.queuedIds()) {
    const message = await fetchMessage(api, id)
    if (!message) {
      store.markGone(id)
      continue
    }
    store.saveQueued(toStoredMessage(message))
    fetched += 1
  }
  return { kind: "full", fetched, deleted: store.finishFullFetch() }
}

export async function fullSync(
  api: GmailApi,
  store: AccountStore,
  limit: number
): Promise<SyncResult> {
  const replacedHistoryId = store.historyId()
  const { historyId } = await api.getProfile()
  const ids = await collectMessageIds(api, limit)
  store.startFullFetch(replacedHistoryId, historyId, ids)
  return fetchQueued(api, store)
}

async function collectHistory(api: GmailApi, startHistoryId: string) {
  const changedIds: string[] = []
  const deletedIds: string[] = []
  let historyId = startHistoryId
  let pageToken: string | undefined
  do {
    const page = await api.listHistory(startHistoryId, pageToken)
    changedIds.push(...page.changedIds)
    deletedIds.push(...page.deletedIds)
    historyId = page.historyId || historyId
    pageToken = page.nextPageToken
  } while (pageToken)
  return { changedIds, deletedIds, historyId }
}

export async function incrementalSync(
  api: GmailApi,
  store: AccountStore,
  startHistoryId: string
): Promise<SyncResult> {
  const history = await collectHistory(api, startHistoryId)
  const deleted = new Set(history.deletedIds)
  deleted.forEach((id) => store.deleteMessage(id))
  const changed = history.changedIds.filter((id) => !deleted.has(id))
  const counts = await storeMessages(api, store, changed)
  store.setHistoryId(history.historyId)
  return {
    kind: "incremental",
    fetched: counts.fetched,
    deleted: deleted.size + counts.deleted,
  }
}

async function resumeFullSync(
  api: GmailApi,
  store: AccountStore,
  recent: SyncResult
): Promise<SyncResult> {
  const rest = await fetchQueued(api, store)
  return {
    kind: rest.kind,
    fetched: recent.fetched + rest.fetched,
    deleted: recent.deleted + rest.deleted,
  }
}

export async function syncMessages(
  api: GmailApi,
  store: AccountStore,
  fullSyncLimit: number
): Promise<SyncResult> {
  const startHistoryId = store.historyId()
  if (!startHistoryId) return fullSync(api, store, fullSyncLimit)
  const interrupted = store.isFullFetchOpen()
  try {
    const recent = await incrementalSync(api, store, startHistoryId)
    return interrupted ? await resumeFullSync(api, store, recent) : recent
  } catch (error) {
    if (!isNotFound(error)) throw error
    return fullSync(api, store, fullSyncLimit)
  }
}
