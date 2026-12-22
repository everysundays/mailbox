import type { AccountStore, StoredMessage } from "@/gmail/store"
import { hasStore, movedAccounts, withStore } from "@/gmail/store"
import { SUSPICIOUS_KIND, UNKNOWN_KIND } from "@/mail/archive"
import { SENDER_RULES } from "@/mail/source"
import type { SenderRule } from "@/mail/source"
import type { AiMail, Classification } from "./mail-ai"

export interface MailInsight extends Classification {
  summary: string
  version?: number
}

export const INSIGHT_VERSION = 3

const INSIGHT_PREFIX = "ai_insight:"
const SUGGESTION_PREFIX = "ai_rule:"
const AI_STATE_PREFIX = "ai_state:"
const LAST_ROUND = "last_round"
const LAST_TURN = "last_turn"
const FAILED_PREFIX = "ai_failed:"
const AI_STATES = ["ok", "failing"] as const
const UNSURE = ""

export type AiState = (typeof AI_STATES)[number]

export function toAiMail(message: StoredMessage, body = ""): AiMail {
  return {
    id: message.id,
    from: message.sender,
    subject: message.subject,
    text: body || message.snippet,
  }
}

export function isCurrentInsight(insight: MailInsight | undefined) {
  return insight?.version === INSIGHT_VERSION
}

export function kindOfInsight(insight: MailInsight | undefined) {
  if (!insight) return UNKNOWN_KIND
  return insight.suspicious ? SUSPICIOUS_KIND : insight.kind
}

export function saveInsight(store: AccountStore, messageId: string, insight: MailInsight) {
  store.writeMeta(`${INSIGHT_PREFIX}${messageId}`, JSON.stringify(insight))
}

function parseInsight(messageId: string, value: string): MailInsight {
  try {
    return JSON.parse(value) as MailInsight
  } catch (cause) {
    throw new Error(`the stored AI reading of message ${messageId} is not JSON`, { cause })
  }
}

export function readInsights(store: AccountStore): Map<string, MailInsight> {
  return new Map(
    [...store.metaByPrefix(INSIGHT_PREFIX)].map(([id, value]) => [id, parseInsight(id, value)])
  )
}

export function saveSuggestion(store: AccountStore, senderId: string, rule: SenderRule | undefined) {
  store.writeMeta(`${SUGGESTION_PREFIX}${senderId}`, rule ?? UNSURE)
}

export function readSuggestions(store: AccountStore): Map<string, SenderRule | undefined> {
  return new Map(
    [...store.metaByPrefix(SUGGESTION_PREFIX)].map(([senderId, value]) => [
      senderId,
      SENDER_RULES.find((rule) => rule === value),
    ])
  )
}

export function saveAiState(store: AccountStore, state: AiState) {
  store.writeMeta(`${AI_STATE_PREFIX}${LAST_ROUND}`, state)
}

export function readAiState(store: AccountStore): AiState | undefined {
  const value = store.metaByPrefix(AI_STATE_PREFIX).get(LAST_ROUND)
  return AI_STATES.find((state) => state === value)
}

export function saveTurn(store: AccountStore, itemId: string, at: number, failed: boolean) {
  store.writeMeta(`${AI_STATE_PREFIX}${LAST_TURN}`, String(at))
  store.writeMeta(`${FAILED_PREFIX}${itemId}`, failed ? String(at) : undefined)
}

export function readLastTurn(store: AccountStore) {
  return Number(store.metaByPrefix(AI_STATE_PREFIX).get(LAST_TURN) ?? 0)
}

export function failedLast<T>(store: AccountStore, items: Array<T>, idOf: (item: T) => string): Array<T> {
  const failures = store.metaByPrefix(FAILED_PREFIX)
  const failedAt = (item: T) => Number(failures.get(idOf(item)) ?? 0)
  return [...items].sort((a, b) => failedAt(a) - failedAt(b))
}

export function readAllAccounts<T>(
  dataDir: string,
  accountIds: Array<string>,
  read: (store: AccountStore) => Map<string, T>
): Map<string, T> {
  return new Map(
    movedAccounts(dataDir, accountIds)
      .filter((accountId) => hasStore(dataDir, accountId))
      .flatMap((accountId) => [...withStore(dataDir, accountId, read)])
  )
}
