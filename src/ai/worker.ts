import type { AccountDeps } from "@/gmail/accounts"
import type { ScheduleDeps } from "@/gmail/schedule"
import type { AiConfig } from "./config"
import { aiRulesStep } from "./round"
import type { AiRunner } from "./runner"

export function workerDeps(
  accountDeps: AccountDeps,
  runner: AiRunner,
  config: AiConfig,
  log: (line: string) => void
): ScheduleDeps {
  return {
    ...accountDeps,
    log,
    applyRules: aiRulesStep(runner, config, log),
  }
}
