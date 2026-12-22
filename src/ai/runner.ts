import { spawn } from "node:child_process"
import os from "node:os"
import { contentFreeCause } from "./answer"
import type { AiConfig } from "./config"
import { readAiConfig } from "./config"

export type AiRunner = (prompt: string) => Promise<string>

export const ISOLATION_ARGS = [
  "--setting-sources",
  "",
  "--safe-mode",
  "--strict-mcp-config",
  "--disable-slash-commands",
]
const CLAUDE_ARGS = [
  "-p",
  "--output-format",
  "json",
  "--tools",
  "",
  "--no-session-persistence",
  ...ISOLATION_ARGS,
]
const GOOGLE_SETTINGS = "GOOGLE_"
const KILL_SIGNAL = "SIGKILL"
const FAILURE_PREVIEW_CHARS = 300

interface ClaudeEnvelope {
  is_error?: unknown
  result?: unknown
}

function claudeArgs(config: AiConfig) {
  if (!config.model) return CLAUDE_ARGS
  return [...CLAUDE_ARGS, "--model", config.model]
}

function envWithoutGoogle() {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith(GOOGLE_SETTINGS))
  )
}

function reportedError(stdout: string) {
  try {
    const { is_error, result } = JSON.parse(stdout) as ClaudeEnvelope
    return is_error && typeof result === "string" ? result : ""
  } catch {
    return ""
  }
}

function failureReason(stdout: string, stderr: string) {
  return (reportedError(stdout) || stderr).slice(0, FAILURE_PREVIEW_CHARS)
}

function runClaude(config: AiConfig, prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(config.claudePath, claudeArgs(config), {
      cwd: os.tmpdir(),
      env: envWithoutGoogle(),
      stdio: ["pipe", "pipe", "pipe"],
    })
    const stdout: Array<Buffer> = []
    const stderr: Array<Buffer> = []
    const timer = setTimeout(() => {
      child.kill(KILL_SIGNAL)
      reject(new Error(`${config.claudePath} -p did not answer within ${config.timeoutMs} ms`))
    }, config.timeoutMs)
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk))
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk))
    child.on("error", (cause) => {
      clearTimeout(timer)
      reject(new Error(`cannot start ${config.claudePath}`, { cause }))
    })
    child.stdin.on("error", (cause) => {
      clearTimeout(timer)
      reject(new Error(`${config.claudePath} -p stopped reading the prompt`, { cause }))
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      if (code === 0) return resolve(Buffer.concat(stdout).toString("utf8"))
      const detail = failureReason(
        Buffer.concat(stdout).toString("utf8"),
        Buffer.concat(stderr).toString("utf8")
      )
      reject(new Error(`${config.claudePath} -p exited with code ${code}: ${detail}`))
    })
    child.stdin.end(prompt)
  })
}

function parseEnvelope(stdout: string): ClaudeEnvelope {
  try {
    return JSON.parse(stdout) as ClaudeEnvelope
  } catch (cause) {
    throw new Error("claude -p printed something other than its JSON result", {
      cause: contentFreeCause(cause),
    })
  }
}

export function resultText(stdout: string): string {
  const envelope = parseEnvelope(stdout)
  if (typeof envelope.result !== "string") {
    throw new Error("claude -p answered without a result text")
  }
  if (envelope.is_error) {
    throw new Error(`claude -p reported an error: ${envelope.result}`)
  }
  return envelope.result
}

export function claudeRunner(config: AiConfig = readAiConfig()): AiRunner {
  return async (prompt) => resultText(await runClaude(config, prompt))
}
