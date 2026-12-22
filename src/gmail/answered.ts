import { SENT_LABEL, senderAddress } from "./message"
import type { AccountStore, StoredMessage } from "./store"

const REPLY_PREFIX = "reply:"

interface PageReply {
  threadId: string
  senderId: string
  date: number
}

export function rememberReply(store: AccountStore, sentId: string, { threadId, sender, date }: StoredMessage) {
  const reply: PageReply = { threadId, senderId: senderAddress(sender), date }
  store.writeMeta(`${REPLY_PREFIX}${sentId}`, JSON.stringify(reply))
}

function pageReplies(store: AccountStore) {
  return new Map(
    [...store.metaByPrefix(REPLY_PREFIX)].map(([sentId, value]) => [sentId, JSON.parse(value) as PageReply])
  )
}

export function answeredCheck(store: AccountStore, messages: Array<StoredMessage>) {
  const replies = pageReplies(store)
  const sentElsewhere = messages.filter(({ id, labels }) => labels.includes(SENT_LABEL) && !replies.has(id))
  const onPage = ({ threadId, sender, date }: StoredMessage) =>
    [...replies.values()].some(
      (reply) => reply.threadId === threadId && reply.senderId === senderAddress(sender) && date <= reply.date
    )
  const inGmail = ({ threadId, date }: StoredMessage) =>
    sentElsewhere.some((sent) => sent.threadId === threadId && date < sent.date)
  return (message: StoredMessage) => onPage(message) || inGmail(message)
}
