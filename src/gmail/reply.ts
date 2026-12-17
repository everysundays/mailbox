import { senderAddress } from "@/mail/gmail-source"
import type { AccountDeps } from "./accounts"
import { recordCommand } from "./commands"
import { headerOf, replyMessage, toRaw } from "./reply-message"
import { withStore } from "./store"
import { listAccountIds, loadAccountFile } from "./tokens"

function accountHolding(deps: AccountDeps, mailId: string) {
  const accountId = listAccountIds(deps.config.accountsDir).find((id) =>
    withStore(deps.config.dataDir, id, (store) => store.messageById(mailId) !== undefined)
  )
  if (!accountId) throw new Error(`mail ${mailId} is not in any connected account`)
  return accountId
}

async function sendFrom(deps: AccountDeps, accountId: string, mailId: string, body: string) {
  const { emailAddress, tokens } = loadAccountFile(deps.config.accountsDir, accountId)
  const api = deps.apiFor(tokens)
  const original = await api.getMessage(mailId)
  const recipient = headerOf(original, "Reply-To") || headerOf(original, "From")
  const message = replyMessage({
    from: emailAddress,
    to: senderAddress(recipient),
    subject: headerOf(original, "Subject"),
    messageId: headerOf(original, "Message-ID"),
    references: headerOf(original, "References"),
    body,
  })
  await api.sendMessage(toRaw(message), original.threadId)
}

export async function sendReply(deps: AccountDeps, mailId: string, body: string) {
  if (!body.trim()) throw new Error(`the reply to mail ${mailId} has no text`)
  const accountId = accountHolding(deps, mailId)
  const time = (deps.now ?? Date.now)()
  try {
    await sendFrom(deps, accountId, mailId, body)
  } catch (cause) {
    const failure = new Error(`sending the reply to mail ${mailId} failed`, { cause })
    recordCommand(deps.config.dataDir, accountId, time, { command: "reply", count: 0, failure })
    throw failure
  }
  recordCommand(deps.config.dataDir, accountId, time, { command: "reply", count: 1 })
}
