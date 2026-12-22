import type { GmailApi } from "./api"
import { isNotFound, refusesEveryMessage } from "./errors"
import type { FetchLimits } from "./pace"
import type { AccountStore, StoredMessage } from "./store"
import { toStoredMessage } from "./store"

const MAX_NEW_FAILURES_IN_A_ROW = 5
const FAILURES_WITHOUT_ANSWER = 5
const NEWEST_QUEUED = 500

export type SyncKind = "full" | "incremental"

export interface SyncResult {
  kind: SyncKind
  fetched: number
  deleted: number
  passedOver?: number
  waiting?: number
}

export interface MissingResult {
  listed: number
  fetched: number
  left: number
}

interface FetchHandlers {
  save: (message: StoredMessage) => void
  missing: (id: string) => void
}

async function collectMessageIds(api: GmailApi, limit = Infinity) {
  const ids = new Set<string>()
  let pageToken: string | undefined
  do {
    const page = await api.listMessageIds(pageToken)
    page.ids.forEach((id) => ids.add(id))
    pageToken = page.nextPageToken
  } while (pageToken && ids.size < limit)
  return [...ids].slice(0, limit)
}

async function fetchMessage(api: GmailApi, id: string) {
  try {
    return await api.getMessage(id)
  } catch (error) {
    if (isNotFound(error)) return undefined
    throw new Error(`Cannot fetch message ${id}`, { cause: error })
  }
}

function ifAny(counts: { passedOver: number; waiting: number }) {
  return Object.fromEntries(
    Object.entries(counts).filter(([, count]) => count > 0)
  )
}

async function fetchEach(
  api: GmailApi,
  store: AccountStore,
  ids: string[],
  limits: FetchLimits,
  { save, missing }: FetchHandlers
) {
  const counts = { fetched: 0, missing: 0, passedOver: 0, waiting: ids.length }
  const failedBefore = store.failedFetches()
  let newFailuresInARow = 0
  for (const id of ids) {
    if (!(await limits.waitTurn())) break
    const answer = await fetchMessage(api, id).catch((error: Error) => error)
    if (answer instanceof Error) {
      if (refusesEveryMessage(answer.cause)) throw answer
      store.queueLast(id)
      counts.waiting -= 1
      counts.passedOver += 1
      if (!failedBefore.has(id)) newFailuresInARow += 1
      if (newFailuresInARow === MAX_NEW_FAILURES_IN_A_ROW) throw answer
      continue
    }
    counts.waiting -= 1
    newFailuresInARow = 0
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

async function checkGmailAnswers(api: GmailApi, store: AccountStore) {
  const id = store.newestFetchedId()
  if (id) await fetchMessage(api, id)
}

export async function fetchQueued(
  api: GmailApi,
  store: AccountStore,
  limits: FetchLimits,
  goneBeforeRound: string[] = []
) {
  const stillGone = new Set(store.goneIds())
  const save = (message: StoredMessage) => store.saveQueued(message)
  const first = await fetchEach(api, store, store.queuedIds(), limits, {
    save,
    missing: (id) => store.markGone(id),
  })
  const again = await fetchEach(
    api,
    store,
    goneBeforeRound.filter((id) => stillGone.has(id)),
    limits,
    { save, missing: (id) => store.deleteGone(id) }
  )
  const answered =
    first.fetched + first.missing + again.fetched + again.missing
  if (answered === 0 && first.passedOver >= FAILURES_WITHOUT_ANSWER)
    await checkGmailAnswers(api, store)
  return {
    fetched: again.fetched + first.fetched,
    deleted: again.missing,
    ...ifAny({ passedOver: first.passedOver, waiting: first.waiting }),
  }
}

export async function fetchMissing(
  api: GmailApi,
  store: AccountStore,
  limits: FetchLimits
): Promise<MissingResult> {
  const listed = await collectMessageIds(api)
  const known = store.knownIds()
  const { fetched, waiting } = await fetchEach(
    api,
    store,
    listed.filter((id) => !known.has(id)),
    limits,
    {
      save: (message) => store.saveMissing(message),
      missing: (id) => store.markGone(id),
    }
  )
  return { listed: listed.length, fetched, left: waiting }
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

async function startOver(api: GmailApi, store: AccountStore) {
  const replacedHistoryId = store.historyId()
  const { historyId } = await api.getProfile()
  const newest = await collectMessageIds(api, NEWEST_QUEUED)
  store.startFullFetch(replacedHistoryId, historyId, newest)
  return { kind: "full" as SyncKind, deleted: 0 }
}

async function queueHistory(
  api: GmailApi,
  store: AccountStore,
  startHistoryId: string
) {
  const kind: SyncKind = store.isFullFetchOpen() ? "full" : "incremental"
  const history = await collectHistory(api, startHistoryId)
  const deleted = new Set(history.deletedIds)
  const changed = new Set(history.changedIds.filter((id) => !deleted.has(id)))
  store.queueChanges(startHistoryId, history.historyId, [...changed], [...deleted])
  return { kind, deleted: deleted.size }
}

async function queueNews(api: GmailApi, store: AccountStore) {
  const startHistoryId = store.historyId()
  if (!startHistoryId) return startOver(api, store)
  try {
    return await queueHistory(api, store, startHistoryId)
  } catch (error) {
    if (!isNotFound(error)) throw error
    return startOver(api, store)
  }
}

export async function syncMessages(
  api: GmailApi,
  store: AccountStore,
  limits: FetchLimits
): Promise<SyncResult> {
  const goneBeforeRound = store.goneIds()
  const news = await queueNews(api, store)
  const queued = await fetchQueued(api, store, limits, goneBeforeRound)
  return { ...queued, kind: news.kind, deleted: news.deleted + queued.deleted }
}
