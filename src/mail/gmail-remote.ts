import { createServerFn } from "@tanstack/react-start"
import { MAX_REPLY_CHARS } from "@/config"
import { ALWAYS_DROP } from "@/mail/archive"
import type { TrashBatch, TrashOptions } from "@/mail/archive"
import { isDay } from "@/mail/day"
import { SENDER_RULES } from "@/mail/source"
import type {
  FinanceQuery,
  MailSource,
  SenderRule,
  SenderRuleChoice,
  TrashedMails,
} from "@/mail/source"
import type { UnsubscribeRequest } from "@/unsubscribe/model"

const isSenderRule = (value: unknown): value is SenderRule =>
  SENDER_RULES.some((rule) => rule === value)

async function gmailSource() {
  const { createAiGmailSource } = await import("@/ai/gmail")
  return createAiGmailSource()
}

function isRuleChoice(value: unknown): value is SenderRuleChoice {
  if (typeof value !== "object" || value === null) return false
  const choice = value as Record<string, unknown>
  return (
    typeof choice.senderId === "string" &&
    isSenderRule(choice.rule)
  )
}

export function validateRuleChoices(input: unknown): Array<SenderRuleChoice> {
  if (!Array.isArray(input) || !input.every(isRuleChoice)) {
    throw new Error(
      `Sender rules must be a list of { senderId, rule: ${SENDER_RULES.join(" | ")} }`
    )
  }
  return input
}

export function validateReply(input: unknown) {
  const reply = input as { mailId?: unknown; body?: unknown } | null
  if (
    typeof reply?.mailId !== "string" ||
    reply.mailId.length === 0 ||
    typeof reply.body !== "string" ||
    reply.body.trim().length === 0 ||
    reply.body.length > MAX_REPLY_CHARS
  ) {
    throw new Error(
      `A reply needs a mailId and a body of 1 to ${MAX_REPLY_CHARS} characters`
    )
  }
  return { mailId: reply.mailId, body: reply.body }
}

export function validateSnooze(input: unknown) {
  const request = input as { mailId?: unknown; returnDay?: unknown } | null
  if (
    typeof request?.mailId !== "string" ||
    request.mailId.length === 0 ||
    !isDay(request.returnDay)
  ) {
    throw new Error("Putting a mail off needs { mailId, returnDay: YYYY-MM-DD }")
  }
  return { mailId: request.mailId, returnDay: request.returnDay }
}

export function validateMailId(input: unknown): string {
  if (typeof input !== "string" || input.length === 0) {
    throw new Error("Moving a mail needs its mail id")
  }
  return input
}

export function validateLowPriority(input: unknown) {
  const request = input as { senderId?: unknown; low?: unknown } | null
  if (typeof request?.senderId !== "string" || request.senderId.length === 0 || typeof request.low !== "boolean") {
    throw new Error("Changing a priority needs { senderId, low: boolean }")
  }
  return { senderId: request.senderId, low: request.low }
}

function isTextList(value: unknown): value is Array<string> {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
}

export interface TrashRequest extends TrashOptions {
  senderId: string
}

export function validateTrashRequest(input: unknown): TrashRequest {
  const request = input as
    | { senderId?: unknown; alwaysDrop?: unknown; shownIds?: unknown }
    | null
  const shownIds = request?.shownIds
  if (
    typeof request?.senderId !== "string" ||
    request.senderId.length === 0 ||
    typeof request.alwaysDrop !== "boolean" ||
    !(shownIds === undefined || isTextList(shownIds))
  ) {
    throw new Error(
      "Trashing a sender needs { senderId, alwaysDrop: boolean, shownIds?: string[] }"
    )
  }
  const base = { senderId: request.senderId, alwaysDrop: request.alwaysDrop }
  return shownIds === undefined ? base : { ...base, shownIds }
}

export function validateSenderId(input: unknown): string {
  if (typeof input !== "string") {
    throw new Error("Opening or dropping a sender needs its sender id")
  }
  return input
}

export function validateAccountId(input: unknown): string {
  if (typeof input !== "string" || input.length === 0) {
    throw new Error("Removing an account needs its account id")
  }
  return input
}

export function validateBatch(input: unknown): TrashBatch {
  const batch = input as
    | { senderId?: unknown; ids?: unknown; previousRule?: unknown }
    | null
  const ids = batch?.ids
  const previousRule = batch?.previousRule
  const ruleOk =
    previousRule === undefined || isSenderRule(previousRule)
  if (
    typeof batch?.senderId !== "string" ||
    batch.senderId.length === 0 ||
    !Array.isArray(ids) ||
    !ids.every((id) => typeof id === "string") ||
    !ruleOk
  ) {
    throw new Error(
      `Undo needs a batch of { senderId, ids: string[], previousRule?: ${SENDER_RULES.join(" | ")} }`
    )
  }
  const base = { senderId: batch.senderId, ids }
  return previousRule === undefined
    ? base
    : { ...base, previousRule }
}

export function validateTrashedMails(input: unknown): TrashedMails {
  const trashed = input as { senderId?: unknown; ids?: unknown; inboxIds?: unknown } | null
  if (typeof trashed?.senderId !== "string" || !isTextList(trashed.ids) || !isTextList(trashed.inboxIds)) {
    throw new Error("Bringing a sender's mail back needs { senderId, ids: string[], inboxIds: string[] }")
  }
  return { senderId: trashed.senderId, ids: trashed.ids, inboxIds: trashed.inboxIds }
}

export function validateUnsubscribeRequest(input: unknown): UnsubscribeRequest {
  const request = input as
    | { senderId?: unknown; accounts?: unknown }
    | null
  const accounts = request?.accounts
  if (
    typeof request?.senderId !== "string" ||
    request.senderId.length === 0 ||
    !Array.isArray(accounts) ||
    !accounts.every((account) => typeof account === "string")
  ) {
    throw new Error(
      "Unsubscribing needs { senderId, accounts: string[] }"
    )
  }
  return { senderId: request.senderId, accounts }
}

const unsubscribeFn = createServerFn({ method: "POST" })
  .validator(validateUnsubscribeRequest)
  .handler(async ({ data }) => (await gmailSource()).unsubscribe(data))

function optionalText(value: unknown): value is string | undefined {
  return value === undefined || typeof value === "string"
}

export function validateFinanceQuery(input: unknown): FinanceQuery {
  const query = input as { kind?: unknown; text?: unknown } | null
  const kind = query?.kind
  const text = query?.text
  if (!query || !optionalText(kind) || !optionalText(text)) {
    throw new Error("A finance query is { kind?: string, text?: string }")
  }
  return { kind, text }
}

const archiveSendersFn = createServerFn().handler(async () =>
  (await gmailSource()).archiveSenders()
)
const trashSenderFn = createServerFn({ method: "POST" })
  .validator(validateTrashRequest)
  .handler(async ({ data: { senderId, ...options } }) =>
    (await gmailSource()).trashSender(senderId, options)
  )
const undoTrashFn = createServerFn({ method: "POST" })
  .validator(validateBatch)
  .handler(async ({ data }) => (await gmailSource()).undoTrash(data))

const accountsFn = createServerFn().handler(async () =>
  (await gmailSource()).accounts()
)
const removeAccountFn = createServerFn({ method: "POST" })
  .validator(validateAccountId)
  .handler(async ({ data }) => (await gmailSource()).removeAccount(data))
const peopleFn = createServerFn().handler(async () =>
  (await gmailSource()).peopleMails()
)
const financeFn = createServerFn().handler(async () =>
  (await gmailSource()).financeSummary()
)
const financeDocumentsFn = createServerFn()
  .validator(validateFinanceQuery)
  .handler(async ({ data }) => (await gmailSource()).financeDocuments(data))
const newSendersFn = createServerFn().handler(async () =>
  (await gmailSource()).newSenders()
)
const senderMailsFn = createServerFn({ method: "POST" })
  .validator(validateSenderId)
  .handler(async ({ data }) => (await gmailSource()).senderMails(data))
const autoHandledFn = createServerFn().handler(async () =>
  (await gmailSource()).autoHandled()
)
const backlogFn = createServerFn().handler(async () =>
  (await gmailSource()).archiveBacklog()
)
const saveRulesFn = createServerFn({ method: "POST" })
  .validator(validateRuleChoices)
  .handler(async ({ data }) => (await gmailSource()).saveSenderRules(data))
const dropSenderFn = createServerFn({ method: "POST" })
  .validator(validateSenderId)
  .handler(async ({ data }) => (await gmailSource()).dropSender(data))
const emptySenderFn = createServerFn({ method: "POST" })
  .validator(validateSenderId)
  .handler(async ({ data }) => (await gmailSource()).emptySender(data))
const refillSenderFn = createServerFn({ method: "POST" })
  .validator(validateTrashedMails)
  .handler(async ({ data }) => (await gmailSource()).refillSender(data))
const sendReplyFn = createServerFn({ method: "POST" })
  .validator(validateReply)
  .handler(async ({ data }) =>
    (await gmailSource()).sendReply(data.mailId, data.body)
  )
const snoozeFn = createServerFn({ method: "POST" })
  .validator(validateSnooze)
  .handler(async ({ data }) =>
    (await gmailSource()).snooze(data.mailId, data.returnDay)
  )

const trashMailFn = createServerFn({ method: "POST" })
  .validator(validateMailId)
  .handler(async ({ data }) => (await gmailSource()).trashMail(data))
const archiveMailFn = createServerFn({ method: "POST" })
  .validator(validateMailId)
  .handler(async ({ data }) => (await gmailSource()).archiveMail(data))
const restoreMailFn = createServerFn({ method: "POST" })
  .validator(validateMailId)
  .handler(async ({ data }) => (await gmailSource()).restoreMail(data))
const setLowPriorityFn = createServerFn({ method: "POST" })
  .validator(validateLowPriority)
  .handler(async ({ data }) => (await gmailSource()).setLowPriority(data.senderId, data.low))

const releaseSenderFn = createServerFn({ method: "POST" })
  .validator(validateSenderId)
  .handler(async ({ data }) => (await gmailSource()).releaseSender(data))

export const gmailRemoteSource: MailSource = {
  accounts: () => accountsFn(),
  removeAccount: (accountId) => removeAccountFn({ data: accountId }),
  peopleMails: () => peopleFn(),
  financeSummary: () => financeFn(),
  financeDocuments: (query) => financeDocumentsFn({ data: query }),
  newSenders: () => newSendersFn(),
  senderMails: (senderId) => senderMailsFn({ data: senderId }),
  autoHandled: () => autoHandledFn(),
  archiveBacklog: () => backlogFn(),
  saveSenderRules: (rules) => saveRulesFn({ data: rules }),
  dropSender: (senderId) => dropSenderFn({ data: senderId }),
  emptySender: (senderId) => emptySenderFn({ data: senderId }),
  refillSender: (trashed) => refillSenderFn({ data: trashed }),
  sendReply: (mailId, body) => sendReplyFn({ data: { mailId, body } }),
  snooze: (mailId, returnDay) => snoozeFn({ data: { mailId, returnDay } }),
  trashMail: (mailId) => trashMailFn({ data: mailId }),
  archiveMail: (mailId) => archiveMailFn({ data: mailId }),
  restoreMail: (mailId) => restoreMailFn({ data: mailId }),
  setLowPriority: (senderId, low) => setLowPriorityFn({ data: { senderId, low } }),
  releaseSender: (senderId) => releaseSenderFn({ data: senderId }),
  archiveSenders: () => archiveSendersFn(),
  trashSender: (senderId, options = ALWAYS_DROP) =>
    trashSenderFn({ data: { senderId, ...options } }),
  undoTrash: (batch) => undoTrashFn({ data: batch }),
  unsubscribe: (request) => unsubscribeFn({ data: request }),
}
