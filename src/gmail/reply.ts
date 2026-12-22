import type { AccountDeps } from "./accounts"
import { rememberReply } from "./answered"
import { recordCommand, writeCommand } from "./commands"
import { senderAddress } from "./message"
import { headerOf, replyMessage, toRaw } from "./reply-message"
import { movedAccounts, withExistingStore, withStore } from "./store"
import { listAccountIds, loadAccountFile } from "./tokens"

function accountHolding(deps: AccountDeps, mailId: string, time: number) {
  const accountIds = movedAccounts(deps.config.dataDir, listAccountIds(deps.config.accountsDir))
  const accountId = accountIds.find((id) =>
    withStore(deps.config.dataDir, id, (store) => store.messageById(mailId) !== undefined)
  )
  if (accountId) return accountId
  const failure = new Error(`mail ${mailId} is not in any connected account`)
  accountIds.forEach((id) =>
    recordCommand(deps.config.dataDir, id, time, { command: "reply", count: 0, orderedBy: "page", failure })
  )
  throw failure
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
  const sentId = await api.sendMessage(toRaw(message), original.threadId)
  return { sentId, answered: { threadId: original.threadId, date: Number(original.internalDate) } }
}

type SentReply = Awaited<ReturnType<typeof sendFrom>>

function recordSent(deps: AccountDeps, accountId: string, time: number, { sentId, answered }: SentReply) {
  try {
    withExistingStore(deps.config.dataDir, accountId, (store) => {
      rememberReply(store, sentId, answered)
      writeCommand(store, accountId, time, { command: "reply", count: 1, orderedBy: "page" })
    })
  } catch (cause) {
    console.error(new Error(`reply ${sentId} was sent but not recorded`, { cause }))
  }
}

export async function sendReply(deps: AccountDeps, mailId: string, body: string) {
  if (!body.trim()) throw new Error(`the reply to mail ${mailId} has no text`)
  const time = (deps.now ?? Date.now)()
  const accountId = accountHolding(deps, mailId, time)
  const sent = await sendFrom(deps, accountId, mailId, body).catch((cause: unknown) => {
    const failure = new Error(`sending the reply to mail ${mailId} failed`, { cause })
    recordCommand(deps.config.dataDir, accountId, time, { command: "reply", count: 0, orderedBy: "page", failure })
    throw failure
  })
  recordSent(deps, accountId, time, sent)
}
