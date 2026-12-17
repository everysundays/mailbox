import { causeChain } from "./errors"
import type { CommandEntry } from "./store"
import { withStore } from "./store"

export type Command = "reply" | "trash" | "undo" | "rule-trash"

export interface CommandOutcome {
  command: Command
  count: number
  failure?: unknown
}

function resultOf(failure: unknown): Pick<CommandEntry, "result" | "cause"> {
  if (failure === undefined) return { result: "ok" }
  return { result: "failed", cause: causeChain(failure) }
}

export function recordCommand(
  dataDir: string,
  accountId: string,
  time: number,
  outcome: CommandOutcome
) {
  withStore(dataDir, accountId, (store) =>
    store.logCommand({
      time,
      accountId,
      command: outcome.command,
      count: outcome.count,
      ...resultOf(outcome.failure),
    })
  )
}
