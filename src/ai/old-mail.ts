import type { AccountDeps } from "@/gmail/accounts"
import { causeChain } from "@/gmail/errors"
import type { AccountStore } from "@/gmail/store"
import { hasStore, withExistingStore } from "@/gmail/store"
import { UNKNOWN_KIND } from "@/mail/archive"
import type { Log } from "./calls"
import { countCalls, saveProgress, stopWhenLate } from "./calls"
import type { AiConfig } from "./config"
import {
  readGuesses,
  readInsights,
  readSortTries,
  saveGuesses,
  saveSortTries,
} from "./insights"
import type { MailHead } from "./mail-ai"
import { sortByHead } from "./mail-ai"
import type { AiRunner } from "./runner"
import { inTurns, isLive, recentSince } from "./selection"

const BATCH_SIZES = [100, 100, 25, 5, 1]
const DIGITS = /\d+/g
const TRIAL_HEAD: MailHead = {
  from: "Weekly News <news@example.com>",
  subject: "This week",
}

interface OldMail {
  accountId: string
  id: string
  head: MailHead
  tries: number
}

type LookAlikes = Array<OldMail>

function unsortedMail(
  store: AccountStore,
  accountId: string,
  before: number
): Array<OldMail> {
  const read = readInsights(store)
  const guessed = readGuesses(store)
  const tries = readSortTries(store)
  const gone = new Set(store.goneIds())
  return store
    .messagesSince(0)
    .filter(
      (message) =>
        message.date < before &&
        isLive(message) &&
        !read.has(message.id) &&
        !guessed.has(message.id) &&
        !gone.has(message.id)
    )
    .map(({ id, sender, subject }) => ({
      accountId,
      id,
      head: { from: sender, subject },
      tries: tries.get(id) ?? 0,
    }))
}

function headKey({ from, subject }: MailHead) {
  return JSON.stringify([from, subject.replace(DIGITS, "0")])
}

function groupLookAlikes(mails: Array<OldMail>): Array<LookAlikes> {
  const groups = new Map<string, LookAlikes>()
  mails.forEach((mail) => {
    const key = headKey(mail.head)
    const group = groups.get(key)
    if (group) group.push(mail)
    else groups.set(key, [mail])
  })
  return [...groups.values()].sort((a, b) => b.length - a.length)
}

function triesOf(group: LookAlikes) {
  return group.reduce((most, { tries }) => Math.max(most, tries), 0)
}

function inBatches(groups: Array<LookAlikes>, size: number) {
  return Array.from({ length: Math.ceil(groups.length / size) }, (_, index) =>
    groups.slice(index * size, (index + 1) * size)
  )
}

function batchesOf(groups: Array<LookAlikes>) {
  const [untried, ...failed] = BATCH_SIZES.map((size, tries) =>
    inBatches(
      groups.filter((group) => triesOf(group) === tries),
      size
    )
  )
  return inTurns([untried, failed.reverse().flat()])
}

function saveToAccounts(
  deps: AccountDeps,
  mails: Array<OldMail>,
  save: (store: AccountStore, mails: Array<OldMail>) => void,
  log: Log
) {
  const accountIds = new Set(mails.map(({ accountId }) => accountId))
  accountIds.forEach((accountId) =>
    saveProgress(
      deps,
      accountId,
      (store) => save(store, mails.filter((mail) => mail.accountId === accountId)),
      log
    )
  )
}

function saveKind(deps: AccountDeps, mails: Array<OldMail>, kind: string, log: Log) {
  saveToAccounts(
    deps,
    mails,
    (store, own) => saveGuesses(store, new Map(own.map(({ id }) => [id, kind]))),
    log
  )
}

function saveFailedSort(deps: AccountDeps, groups: Array<LookAlikes>, log: Log) {
  groups.forEach((group) => {
    const tries = triesOf(group) + 1
    if (tries >= BATCH_SIZES.length) return saveKind(deps, group, UNKNOWN_KIND, log)
    saveToAccounts(
      deps,
      group,
      (store, own) => saveSortTries(store, own.map(({ id }) => id), tries),
      log
    )
  })
}

function withoutRemovedAccounts(dataDir: string, batch: Array<LookAlikes>) {
  const accountIds = new Set(batch.flat().map(({ accountId }) => accountId))
  const present = new Set([...accountIds].filter((id) => hasStore(dataDir, id)))
  return batch
    .map((group) => group.filter(({ accountId }) => present.has(accountId)))
    .filter((group) => group.length > 0)
}

function readUnsorted(deps: AccountDeps, accountIds: Array<string>, log: Log) {
  return accountIds.flatMap((accountId) => {
    try {
      return withExistingStore(deps.config.dataDir, accountId, (store) =>
        unsortedMail(store, accountId, recentSince(deps))
      )
    } catch (error) {
      log(`account ${accountId}: old mail not sorted: ${causeChain(error)}`)
      return []
    }
  })
}

async function answersTrial(runner: AiRunner, isLate: () => boolean) {
  if (isLate()) return false
  return sortByHead(runner, [TRIAL_HEAD]).then(
    () => true,
    () => false
  )
}

export async function sortOldMail(
  runner: AiRunner,
  deps: AccountDeps,
  accountIds: Array<string>,
  config: AiConfig,
  isLate: () => boolean,
  log: Log
): Promise<void> {
  const { calls, counted } = countCalls(runner)
  const unanswered: Array<LookAlikes> = []
  const unsorted = readUnsorted(deps, accountIds, log)
  if (unsorted.length === 0) return
  const batches = batchesOf(groupLookAlikes(unsorted)).slice(0, config.sortCallsPerRound)
  let sorted = 0
  for (const planned of batches) {
    if (isLate()) break
    const batch = withoutRemovedAccounts(deps.config.dataDir, planned)
    if (batch.length === 0) continue
    const { late, punctual } = stopWhenLate(counted, isLate)
    const answeredBefore = calls.answered
    try {
      const kinds = await sortByHead(punctual, batch.map(([mail]) => mail.head))
      batch.forEach((group, index) => {
        const kind = kinds[index]
        if (kind === undefined) return saveFailedSort(deps, [group], log)
        saveKind(deps, group, kind, log)
        sorted += group.length
      })
    } catch (error) {
      if (late.refused) break
      log(causeChain(error))
      if (calls.answered > answeredBefore) saveFailedSort(deps, batch, log)
      else unanswered.push(...batch)
    }
  }
  log(
    `AI sorted ${sorted} old mails with ${calls.answered + calls.failed} calls, ${unsorted.length - sorted} left`
  )
  if (unanswered.length === 0) return
  if (calls.answered > 0 || (await answersTrial(counted, isLate)))
    saveFailedSort(deps, unanswered, log)
}
