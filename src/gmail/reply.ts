import { BODY_MAX_CHARS } from "@/config"
import type { SentReply } from "@/mail/source"
import { oneLine } from "@/mail/text"
import type { AccountDeps } from "./accounts"
import type { GmailApi, GmailMessage } from "./api"
import { rememberReply, replyFromPage } from "./answered"
import { recordCommand, writeCommand } from "./commands"
import { senderAddress } from "./message"
import { headerOf, replyMessage, toRaw } from "./reply-message"
import { forgetAttempt, rememberAttempt, sentBeforeAttempt } from "./reply-attempts"
import { movedAccounts, toStoredMessage, withExistingStore, withStore } from "./store"
import { listAccountIds, loadAccountFile } from "./tokens"

interface MailToAnswer {
  deps: AccountDeps
  api: GmailApi
  accountId: string
  emailAddress: string
  original: GmailMessage
}

const lastSend = new Map<string, Promise<unknown>>()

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

async function openMail(deps: AccountDeps, accountId: string, mailId: string): Promise<MailToAnswer> {
  const { emailAddress, tokens } = loadAccountFile(deps.config.accountsDir, accountId)
  const api = deps.apiFor(tokens)
  return { deps, api, accountId, emailAddress, original: await api.getMessage(mailId) }
}

function recordSent({ deps, accountId, original }: MailToAnswer, time: number, sentId: string) {
  try {
    withExistingStore(deps.config.dataDir, accountId, (store) => {
      rememberReply(store, sentId, toStoredMessage(original))
      forgetAttempt(store, original.id)
      writeCommand(store, accountId, time, { command: "reply", count: 1, orderedBy: "page" })
    })
  } catch (cause) {
    console.error(new Error(`reply ${sentId} was sent but not recorded`, { cause }))
  }
}

async function sentByLostAttempt({ api, original }: MailToAnswer, sentBefore: Array<string>) {
  const messageId = headerOf(original, "Message-ID")
  const sentSince = (await api.sentInThread(original.threadId)).filter((id) => !sentBefore.includes(id))
  for (const id of sentSince) {
    if (id !== original.id && headerOf(await api.getMessage(id), "In-Reply-To") === messageId) return id
  }
}

async function earlierReply(mail: MailToAnswer, time: number) {
  const { deps, accountId, original } = mail
  const { recorded, sentBefore } = withExistingStore(deps.config.dataDir, accountId, (store) => ({
    recorded: replyFromPage(store, toStoredMessage(original)),
    sentBefore: sentBeforeAttempt(store, original.id),
  }))
  if (recorded || !sentBefore) return recorded
  const found = await sentByLostAttempt(mail, sentBefore)
  if (found) recordSent(mail, time, found)
  return found
}

async function startAttempt({ deps, api, accountId, original }: MailToAnswer) {
  const sentBefore = await api.sentInThread(original.threadId)
  withExistingStore(deps.config.dataDir, accountId, (store) => rememberAttempt(store, original.id, sentBefore))
}

function rawReply({ emailAddress, original }: MailToAnswer, body: string) {
  const recipient = headerOf(original, "Reply-To") || headerOf(original, "From")
  return toRaw(
    replyMessage({
      from: emailAddress,
      to: senderAddress(recipient),
      subject: headerOf(original, "Subject"),
      messageId: headerOf(original, "Message-ID"),
      references: headerOf(original, "References"),
      body,
    })
  )
}

async function hasText(api: GmailApi, sentId: string, body: string) {
  const text = Array.from(oneLine(body)).slice(0, BODY_MAX_CHARS).join("")
  return (await api.getMessageBody(sentId)) === text
}

async function sendOnce(deps: AccountDeps, accountId: string, mailId: string, body: string): Promise<SentReply> {
  const time = (deps.now ?? Date.now)()
  try {
    const mail = await openMail(deps, accountId, mailId)
    const earlier = await earlierReply(mail, time)
    if (earlier) return (await hasText(mail.api, earlier, body)) ? "sent" : "other-text-sent-before"
    await startAttempt(mail)
    recordSent(mail, time, await mail.api.sendMessage(rawReply(mail, body), mail.original.threadId))
    return "sent"
  } catch (cause) {
    const failure = new Error(`sending the reply to mail ${mailId} failed`, { cause })
    recordCommand(deps.config.dataDir, accountId, time, { command: "reply", count: 0, orderedBy: "page", failure })
    throw failure
  }
}

export async function sendReply(deps: AccountDeps, mailId: string, body: string) {
  if (!body.trim()) throw new Error(`the reply to mail ${mailId} has no text`)
  const accountId = accountHolding(deps, mailId, (deps.now ?? Date.now)())
  const before = lastSend.get(mailId) ?? Promise.resolve()
  const send = before.catch(() => undefined).then(() => sendOnce(deps, accountId, mailId, body))
  lastSend.set(mailId, send)
  try {
    return await send
  } finally {
    if (lastSend.get(mailId) === send) lastSend.delete(mailId)
  }
}
