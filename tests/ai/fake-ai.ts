import { readAiConfig } from "@/ai/config"
import { aiReadingStep, aiRulesStep } from "@/ai/round"
import type { AiRunner } from "@/ai/runner"
import type { RulesStep } from "@/gmail/schedule"

export interface FakeAi {
  runner: AiRunner
  prompts: Array<string>
}

export function fakeAi(answer: (prompt: string) => unknown): FakeAi {
  const prompts: Array<string> = []
  return {
    prompts,
    runner: async (prompt) => {
      prompts.push(prompt)
      const value = answer(prompt)
      return typeof value === "string" ? value : JSON.stringify(value)
    },
  }
}

export function aiSteps(runner: AiRunner, log: (line: string) => void, config = readAiConfig({})) {
  return {
    readStored: aiReadingStep(runner, config, log),
    applyRules: aiRulesStep(log),
  }
}

export function readThenRules(runner: AiRunner, log: (line: string) => void): RulesStep {
  const { readStored, applyRules } = aiSteps(runner, log)
  return async (deps, accountId) => {
    await readStored(deps, [accountId], (deps.now ?? Date.now)())
    return applyRules(deps, accountId)
  }
}
