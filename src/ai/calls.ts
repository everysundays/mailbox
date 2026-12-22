import type { AccountDeps } from "@/gmail/accounts"
import { causeChain } from "@/gmail/errors"
import { intervalMs } from "@/gmail/schedule"
import type { AccountStore } from "@/gmail/store"
import { hasStore, withExistingStore } from "@/gmail/store"
import type { AiConfig } from "./config"
import type { AiRunner } from "./runner"

const ROUND_END_MS = 60_000

export type Log = (line: string) => void

export interface CallCounts {
  answered: number
  failed: number
}

export function countCalls(runner: AiRunner) {
  const calls: CallCounts = { answered: 0, failed: 0 }
  const counted: AiRunner = async (prompt) => {
    try {
      const text = await runner(prompt)
      calls.answered += 1
      return text
    } catch (error) {
      calls.failed += 1
      throw error
    }
  }
  return { calls, counted }
}

export function lateCheck(
  deps: AccountDeps,
  config: AiConfig,
  roundStartedAt: number
) {
  const now = deps.now ?? Date.now
  const interval = intervalMs(deps)
  const stopAt =
    roundStartedAt +
    Math.max(interval / 2, interval - config.timeoutMs - ROUND_END_MS)
  return () => now() >= stopAt
}

export function stopWhenLate(runner: AiRunner, isLate: () => boolean) {
  const late = { refused: false }
  const punctual: AiRunner = async (prompt) => {
    late.refused = isLate()
    if (late.refused) throw new Error("the round is near its end")
    return runner(prompt)
  }
  return { late, punctual }
}

export function saveProgress(
  deps: AccountDeps,
  accountId: string,
  save: (store: AccountStore) => void,
  log: Log
) {
  const { dataDir } = deps.config
  try {
    if (hasStore(dataDir, accountId))
      withExistingStore(dataDir, accountId, save)
  } catch (error) {
    log(`account ${accountId}: AI progress not saved: ${causeChain(error)}`)
  }
}
