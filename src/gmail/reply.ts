import { setTimeout as sleep } from "node:timers/promises"
import { MAX_REPLY_CHARS } from "@/config"
import type { SentReply } from "@/mail/source"
import { oneLine } from "@/mail/text"
import type { AccountDeps } from "./accounts"
import type { GmailApi, GmailMessage } from "./api"
import { rememberReply, repliedFromPage, replyFromPage } from "./answered"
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

const SECOND_LOOK_MS = 3000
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

function recipientOf(original: GmailMessage) {
  return senderAddress(headerOf(original, "Reply-To") || headerOf(original, "From"))
}

function answers(sent: GmailMessage, original: GmailMessage) {
  const sameTo = senderAddress(headerOf(sent, "To")) === recipientOf(original)
  const messageId = headerOf(original, "Message-ID")
  return headerOf(sent, "In-Reply-To") === messageId && (messageId !== "" || sameTo)
}

async function findReply({ api, original }: MailToAnswer, otherSent: Array<string>) {
  const sentSince = (await api.sentInThread(original.threadId)).filter((id) => !otherSent.includes(id))
  for (const id of sentSince) {
    if (id !== original.id && answers(await api.getMessage(id), original)) return id
  }
}

async function sentByLostAttempt(mail: MailToAnswer, otherSent: Array<string>) {
  const found = await findReply(mail, otherSent)
  if (found) return found
  await (mail.deps.pause ?? sleep)(SECOND_LOOK_MS)
  return findReply(mail, otherSent)
}

async function earlierReply(mail: MailToAnswer, time: number) {
  const { deps, accountId, original } = mail
  const { recorded, sentBefore, otherReplies } = withExistingStore(deps.config.dataDir, accountId, (store) => ({
    recorded: replyFromPage(store, toStoredMessage(original)),
    sentBefore: sentBeforeAttempt(store, original.id),
    otherReplies: repliedFromPage(store),
  }))
  if (recorded || !sentBefore) return recorded
  const found = await sentByLostAttempt(mail, [...sentBefore, ...otherReplies])
  if (found) recordSent(mail, time, found)
  return found
}

async function startAttempt({ deps, api, accountId, original }: MailToAnswer) {
  const sentBefore = await api.sentInThread(original.threadId)
  withExistingStore(deps.config.dataDir, accountId, (store) => rememberAttempt(store, original.id, sentBefore))
}

function rawReply({ emailAddress, original }: MailToAnswer, body: string) {
  return toRaw(
    replyMessage({
      from: emailAddress,
      to: recipientOf(original),
      subject: headerOf(original, "Subject"),
      messageId: headerOf(original, "Message-ID"),
      references: headerOf(original, "References"),
      body,
    })
  )
}

async function hasText(api: GmailApi, sentId: string, body: string) {
  return (await api.getMessageBody(sentId, MAX_REPLY_CHARS)) === oneLine(body)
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
