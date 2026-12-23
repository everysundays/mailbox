import { causeChain } from "./errors"
import type { AccountStore, CommandEntry, CommandOrigin } from "./store"
import { withStore } from "./store"

export type Command = "reply" | "trash" | "archive" | "undo" | "rule-trash"

export interface CommandOutcome {
  command: Command
  count: number
  orderedBy: CommandOrigin
  failure?: unknown
}

function resultOf(failure: unknown): Pick<CommandEntry, "result" | "cause"> {
  if (failure === undefined) return { result: "ok" }
  return { result: "failed", cause: causeChain(failure) }
}

export function writeCommand(
  store: AccountStore,
  accountId: string,
  time: number,
  outcome: CommandOutcome
) {
  store.logCommand({
    time,
    accountId,
    command: outcome.command,
    count: outcome.count,
    orderedBy: outcome.orderedBy,
    ...resultOf(outcome.failure),
  })
}

export function recordCommand(
  dataDir: string,
  accountId: string,
  time: number,
  outcome: CommandOutcome
) {
  withStore(dataDir, accountId, (store) =>
    writeCommand(store, accountId, time, outcome)
  )
}
