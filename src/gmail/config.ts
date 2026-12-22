import path from "node:path"

export const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.send",
]

const DEFAULT_ACCOUNTS_DIR = "accounts"
const DEFAULT_DATA_DIR = "data"
const DEFAULT_QUIET_DAYS = 14
const DEFAULT_RECENT_DAYS = 7
const DEFAULT_FULL_SYNC_LIMIT = 2000
const DEFAULT_SYNC_INTERVAL_MINUTES = 15
const DEFAULT_MAX_ROUND_MINUTES = 60
const DEFAULT_UNSUBSCRIBE_TIMEOUT_MS = 10_000

export interface GmailConfig {
  clientId: string
  clientSecret: string
  redirectUri: string
  accountsDir: string
  dataDir: string
  quietDays: number
  recentDays: number
  fullSyncLimit: number
  syncIntervalMinutes: number
  maxRoundMinutes: number
  unsubscribeTimeoutMs: number
}

type Env = Record<string, string | undefined>

export function positiveNumber(value: string | undefined, fallback: number) {
  const parsed = Number(value)
  if (!value || !Number.isFinite(parsed) || parsed <= 0) return fallback
  return parsed
}

export function readGmailConfig(env: Env = process.env): GmailConfig {
  return {
    clientId: env.GOOGLE_CLIENT_ID ?? "",
    clientSecret: env.GOOGLE_CLIENT_SECRET ?? "",
    redirectUri: env.GOOGLE_REDIRECT_URI ?? "",
    accountsDir: path.resolve(env.MAILBOX_ACCOUNTS_DIR || DEFAULT_ACCOUNTS_DIR),
    dataDir: path.resolve(env.MAILBOX_DATA_DIR || DEFAULT_DATA_DIR),
    quietDays: positiveNumber(env.MAILBOX_QUIET_DAYS, DEFAULT_QUIET_DAYS),
    recentDays: positiveNumber(env.MAILBOX_RECENT_DAYS, DEFAULT_RECENT_DAYS),
    fullSyncLimit: positiveNumber(
      env.MAILBOX_FULL_SYNC_LIMIT,
      DEFAULT_FULL_SYNC_LIMIT
    ),
    syncIntervalMinutes: positiveNumber(
      env.MAILBOX_SYNC_INTERVAL_MINUTES,
      DEFAULT_SYNC_INTERVAL_MINUTES
    ),
    maxRoundMinutes: positiveNumber(
      env.MAILBOX_MAX_ROUND_MINUTES,
      DEFAULT_MAX_ROUND_MINUTES
    ),
    unsubscribeTimeoutMs: positiveNumber(
      env.MAILBOX_UNSUBSCRIBE_TIMEOUT_MS,
      DEFAULT_UNSUBSCRIBE_TIMEOUT_MS
    ),
  }
}

export function assertOAuthConfigured(config: GmailConfig) {
  const missing = (
    [
      ["GOOGLE_CLIENT_ID", config.clientId],
      ["GOOGLE_CLIENT_SECRET", config.clientSecret],
      ["GOOGLE_REDIRECT_URI", config.redirectUri],
    ] as const
  )
    .filter(([, value]) => !value)
    .map(([name]) => name)
  if (missing.length === 0) return
  throw new Error(
    `Gmail OAuth is not configured: missing ${missing.join(", ")}`
  )
}
