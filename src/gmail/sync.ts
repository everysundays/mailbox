import type { GmailApi } from "./api"
import { isNotFound, refusesEveryMessage } from "./errors"
import type { AccountStore, StoredMessage } from "./store"
import { toStoredMessage } from "./store"

const MAX_FAILURES_IN_A_ROW = 5

export type SyncKind = "full" | "incremental"

export interface SyncResult {
  kind: SyncKind
  fetched: number
  deleted: number
  passedOver?: number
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

function ifAny(passedOver: number) {
  return passedOver > 0 ? { passedOver } : {}
}

async function fetchEach(
  api: GmailApi,
  store: AccountStore,
  ids: Iterable<string>,
  save: (message: StoredMessage) => void,
  missing: (id: string) => void
) {
  const counts = { fetched: 0, missing: 0, passedOver: 0 }
  let failuresInARow = 0
  for (const id of ids) {
    const answer = await fetchMessage(api, id).catch((error: Error) => error)
    if (answer instanceof Error) {
      if (refusesEveryMessage(answer.cause)) throw answer
      store.queueLast(id)
      counts.passedOver += 1
      failuresInARow += 1
      if (failuresInARow === MAX_FAILURES_IN_A_ROW) throw answer
      continue
    }
    failuresInARow = 0
    if (answer) {
      save(toStoredMessage(answer))
      counts.fetched += 1
    } else {
      missing(id)
      counts.missing += 1
    }
  }
  return counts
}

function storeMessages(api: GmailApi, store: AccountStore, ids: string[]) {
  return fetchEach(
    api,
    store,
    new Set(ids),
    (message) => store.saveFetched(message),
    (id) => store.markGone(id)
  )
}

async function fetchQueued(
  api: GmailApi,
  store: AccountStore,
  goneBeforeRound: string[] = []
): Promise<SyncResult> {
  const stillGone = new Set(store.goneIds())
  const again = await fetchEach(
    api,
    store,
    goneBeforeRound.filter((id) => stillGone.has(id)),
    (message) => store.saveQueued(message),
    (id) => store.deleteGone(id)
  )
  const first = await fetchEach(
    api,
    store,
    store.queuedIds(),
    (message) => store.saveQueued(message),
    (id) => store.markGone(id)
  )
  return {
    kind: "full",
    fetched: again.fetched + first.fetched,
    deleted: again.missing,
    ...ifAny(first.passedOver),
  }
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
    deleted: deleted.size,
    ...ifAny(counts.passedOver),
  }
}

async function resumeFullSync(
  api: GmailApi,
  store: AccountStore,
  goneBeforeRound: string[],
  recent: SyncResult
): Promise<SyncResult> {
  const rest = await fetchQueued(api, store, goneBeforeRound)
  return {
    ...rest,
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
  const goneBeforeRound = store.goneIds()
  try {
    const recent = await incrementalSync(api, store, startHistoryId)
    return interrupted
      ? await resumeFullSync(api, store, goneBeforeRound, recent)
      : recent
  } catch (error) {
    if (!isNotFound(error)) throw error
    return fullSync(api, store, fullSyncLimit)
  }
}
