import type { GmailMessage } from "./api"
import { headerValue } from "./store"

const LINE_BREAKS = /[\r\n]+/g
const BODY_LINE_BREAKS = /\r\n|\r|\n/g
const REPLY_PREFIX = "Re: "
const ALREADY_REPLY = /^re:/i
const ASCII_ONLY = /^[\x20-\x7e]*$/
const ENCODED_WORD_CHARS = 11
const BASE64_LINE_LENGTH = 76
const CRLF = "\r\n"
const FOLD = `${CRLF} `

export interface ReplyParts {
  from: string
  to: string
  subject: string
  messageId: string
  references: string
  body: string
}

export function oneLine(value: string) {
  return value.replace(LINE_BREAKS, " ").trim()
}

export function headerOf(message: GmailMessage, name: string) {
  return oneLine(headerValue(message, name))
}

export function replySubject(subject: string) {
  const line = oneLine(subject)
  return ALREADY_REPLY.test(line) ? line : `${REPLY_PREFIX}${line}`
}

function chunks(text: string, size: number) {
  const chars = [...text]
  const parts: string[] = []
  for (let start = 0; start < chars.length; start += size) {
    parts.push(chars.slice(start, start + size).join(""))
  }
  return parts
}

export function encodeHeaderText(text: string) {
  if (ASCII_ONLY.test(text)) return text
  return chunks(text, ENCODED_WORD_CHARS)
    .map((part) => `=?UTF-8?B?${Buffer.from(part, "utf8").toString("base64")}?=`)
    .join(FOLD)
}

function base64Body(body: string) {
  const crlf = body.replace(BODY_LINE_BREAKS, CRLF)
  const encoded = Buffer.from(crlf, "utf8").toString("base64")
  return chunks(encoded, BASE64_LINE_LENGTH).join(CRLF)
}

function threadHeaders(messageId: string, references: string) {
  if (!messageId) return []
  const chain = oneLine(`${references} ${messageId}`)
  return [`In-Reply-To: ${messageId}`, `References: ${chain}`]
}

export function replyMessage(parts: ReplyParts) {
  const headers = [
    `From: ${oneLine(parts.from)}`,
    `To: ${oneLine(parts.to)}`,
    `Subject: ${encodeHeaderText(replySubject(parts.subject))}`,
    ...threadHeaders(oneLine(parts.messageId), oneLine(parts.references)),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ]
  return [...headers, "", base64Body(parts.body)].join(CRLF)
}

export function toRaw(message: string) {
  return Buffer.from(message, "utf8").toString("base64url")
}
