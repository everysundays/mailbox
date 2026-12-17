import type { AiRunner } from "@/ai/runner"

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
