import { isUnsubscribed } from "@/unsubscribe/model"
import type {
  FailReason,
  SenderMailbox,
  SenderUnsubscribe,
  UnsubscribeOutcome,
  UnsubscribeRequest,
  UnsubscribeStatus,
} from "@/unsubscribe/model"
import { failReasonOf } from "@/unsubscribe/one-click-error"
import type { OneClickPost } from "@/unsubscribe/one-click-error"

function outcome(mailbox: SenderMailbox, status: UnsubscribeStatus): UnsubscribeOutcome {
  return { account: mailbox.account, way: mailbox.way, status }
}

function failed(mailbox: SenderMailbox, reason: FailReason, at: number) {
  return outcome(mailbox, { state: "failed", at, reason })
}

async function unsubscribeMailbox(
  mailbox: SenderMailbox,
  senderId: string,
  post: OneClickPost,
  at: number
): Promise<UnsubscribeOutcome> {
  if (mailbox.status && isUnsubscribed(mailbox)) return outcome(mailbox, mailbox.status)
  if (mailbox.way === "none") return failed(mailbox, "no-way", at)
  if (mailbox.way !== "one-click" || !mailbox.url) return outcome(mailbox, { state: "waiting", at })
  try {
    await post(mailbox.url)
    return outcome(mailbox, { state: "unsubscribed", at })
  } catch (cause) {
    console.error(new Error(`one-click unsubscribe from ${senderId} for ${mailbox.account} failed`, { cause }))
    return failed(mailbox, failReasonOf(cause), at)
  }
}

export function runUnsubscribe(
  sender: SenderUnsubscribe,
  request: UnsubscribeRequest,
  post: OneClickPost,
  at: number
): Promise<Array<UnsubscribeOutcome>> {
  const chosen = sender.mailboxes.filter((m) => request.accounts.includes(m.account))
  if (sender.guarded) return Promise.resolve(chosen.map((m) => failed(m, "guarded", at)))
  return Promise.all(chosen.map((m) => unsubscribeMailbox(m, request.senderId, post, at)))
}
