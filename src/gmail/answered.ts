import { SENT_LABEL } from "./message"
import type { AccountStore, StoredMessage } from "./store"

const REPLY_PREFIX = "reply:"

type Answered = Pick<StoredMessage, "threadId" | "date">

export function rememberReply(store: AccountStore, sentId: string, { threadId, date }: Answered) {
  store.writeMeta(`${REPLY_PREFIX}${sentId}`, JSON.stringify({ threadId, date }))
}

function pageReplies(store: AccountStore) {
  return new Map(
    [...store.metaByPrefix(REPLY_PREFIX)].map(([sentId, value]) => [sentId, JSON.parse(value) as Answered])
  )
}

export function answeredCheck(store: AccountStore, messages: Array<StoredMessage>) {
  const replies = pageReplies(store)
  const sentElsewhere = messages.filter(({ id, labels }) => labels.includes(SENT_LABEL) && !replies.has(id))
  return ({ threadId, date }: StoredMessage) =>
    [...replies.values()].some((reply) => reply.threadId === threadId && date <= reply.date) ||
    sentElsewhere.some((sent) => sent.threadId === threadId && date < sent.date)
}
