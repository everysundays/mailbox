import { positiveNumber } from "@/gmail/config"

const DEFAULT_CLAUDE_PATH = "claude"
const DEFAULT_TIMEOUT_SECONDS = 120
const DEFAULT_MAILS_PER_ROUND = 20
const MS_PER_SECOND = 1000

export interface AiConfig {
  claudePath: string
  model: string
  timeoutMs: number
  mailsPerRound: number
}

type Env = Record<string, string | undefined>

export function readAiConfig(env: Env = process.env): AiConfig {
  return {
    claudePath: env.MAILBOX_CLAUDE_PATH || DEFAULT_CLAUDE_PATH,
    model: env.MAILBOX_CLAUDE_MODEL ?? "",
    timeoutMs:
      positiveNumber(env.MAILBOX_CLAUDE_TIMEOUT_SECONDS, DEFAULT_TIMEOUT_SECONDS) *
      MS_PER_SECOND,
    mailsPerRound: positiveNumber(
      env.MAILBOX_AI_MAILS_PER_ROUND,
      DEFAULT_MAILS_PER_ROUND
    ),
  }
}
