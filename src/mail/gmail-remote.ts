import { createServerFn } from "@tanstack/react-start"
import type { MailSource, SenderRule, SenderRuleChoice } from "@/mail/source"

const SENDER_RULES: ReadonlyArray<string> = [
  "keep",
  "look",
  "drop",
] satisfies Array<SenderRule>

async function gmailSource() {
  const { createGmailSource } = await import("@/mail/gmail-source")
  return createGmailSource()
}

function isRuleChoice(value: unknown): value is SenderRuleChoice {
  if (typeof value !== "object" || value === null) return false
  const choice = value as Record<string, unknown>
  return (
    typeof choice.senderId === "string" &&
    SENDER_RULES.includes(String(choice.rule))
  )
}

export function validateRuleChoices(input: unknown): Array<SenderRuleChoice> {
  if (!Array.isArray(input) || !input.every(isRuleChoice)) {
    throw new Error(
      "Sender rules must be a list of { senderId, rule: keep | look | drop }"
    )
  }
  return input
}

function validateReply(input: unknown) {
  const reply = input as { mailId?: unknown; body?: unknown } | null
  if (typeof reply?.mailId !== "string" || typeof reply.body !== "string") {
    throw new Error("A reply needs a mailId and a body")
  }
  return { mailId: reply.mailId, body: reply.body }
}

const accountsFn = createServerFn().handler(async () =>
  (await gmailSource()).accounts()
)
const peopleFn = createServerFn().handler(async () =>
  (await gmailSource()).peopleMails()
)
const financeFn = createServerFn().handler(async () =>
  (await gmailSource()).financeSummary()
)
const newSendersFn = createServerFn().handler(async () =>
  (await gmailSource()).newSenders()
)
const autoHandledFn = createServerFn().handler(async () =>
  (await gmailSource()).autoHandled()
)
const backlogFn = createServerFn().handler(async () =>
  (await gmailSource()).archiveBacklog()
)
const saveRulesFn = createServerFn({ method: "POST" })
  .validator(validateRuleChoices)
  .handler(async ({ data }) => (await gmailSource()).saveSenderRules(data))
const sendReplyFn = createServerFn({ method: "POST" })
  .validator(validateReply)
  .handler(async ({ data }) =>
    (await gmailSource()).sendReply(data.mailId, data.body)
  )

export const gmailRemoteSource: MailSource = {
  accounts: () => accountsFn(),
  peopleMails: () => peopleFn(),
  financeSummary: () => financeFn(),
  newSenders: () => newSendersFn(),
  autoHandled: () => autoHandledFn(),
  archiveBacklog: () => backlogFn(),
  saveSenderRules: (rules) => saveRulesFn({ data: rules }),
  sendReply: (mailId, body) => sendReplyFn({ data: { mailId, body } }),
}
