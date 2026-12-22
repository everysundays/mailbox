import { existsSync } from "node:fs"
import type { AiState } from "@/ai/insights"
import { readAiState } from "@/ai/insights"
import type { GmailConfig } from "@/gmail/config"
import { causeChain } from "@/gmail/errors"
import type { AccountStore } from "@/gmail/store"
import { databasePath, withStore } from "@/gmail/store"
import { listAccountIds, loadAccountFile } from "@/gmail/tokens"

const MS_PER_SECOND = 1000
const MAX_ROUND_AGE_MS = 30 * 60 * MS_PER_SECOND
const HTTP_OK = 200
const HTTP_UNAVAILABLE = 503

export interface HealthReport {
  commit: string
  healthy: boolean
  lastRoundAgeSeconds: number | null
  summarising: AiState | "unknown"
}

interface AccountRound {
  addedAt?: number
  fetchedAt?: number
  aiState?: AiState
}

function fetchedAt(store: AccountStore) {
  const stuck = store.authError() ?? store.syncError()
  return stuck === undefined ? store.heartbeatAt() : store.lastSyncAt()
}

function accountRound(config: GmailConfig, accountId: string): AccountRound {
  const { addedAt } = loadAccountFile(config.accountsDir, accountId)
  if (!existsSync(databasePath(config.dataDir, accountId))) return { addedAt }
  return withStore(config.dataDir, accountId, (store) => ({
    addedAt,
    fetchedAt: fetchedAt(store),
    aiState: readAiState(store),
  }))
}

function readRounds(config: GmailConfig) {
  try {
    return listAccountIds(config.accountsDir).map((accountId) =>
      accountRound(config, accountId)
    )
  } catch (error) {
    console.error("Cannot read the last mail round:", causeChain(error))
    return []
  }
}

function oldestRoundAge(rounds: Array<AccountRound>, now: number) {
  if (rounds.every((round) => round.fetchedAt === undefined)) return undefined
  const times = rounds.map((round) => round.fetchedAt ?? round.addedAt ?? 0)
  return Math.max(0, now - Math.min(...times))
}

function overallAiState(rounds: Array<AccountRound>) {
  const states = rounds.map((round) => round.aiState)
  if (states.includes("failing")) return "failing"
  return states.includes("ok") ? "ok" : "unknown"
}

export function healthReport(
  config: GmailConfig,
  commit: string,
  now = Date.now()
): HealthReport {
  const rounds = readRounds(config)
  const age = oldestRoundAge(rounds, now)
  return {
    commit,
    healthy: age !== undefined && age <= MAX_ROUND_AGE_MS,
    lastRoundAgeSeconds:
      age === undefined ? null : Math.floor(age / MS_PER_SECOND),
    summarising: overallAiState(rounds),
  }
}

export function healthResponse(report: HealthReport) {
  return Response.json(report, {
    status: report.healthy ? HTTP_OK : HTTP_UNAVAILABLE,
    headers: { "Cache-Control": "no-store" },
  })
}
