import type { gmail_v1 } from "@googleapis/gmail"
import { BODY_MAX_CHARS, BODY_SOURCE_MAX_CHARS } from "@/config"
import { oneLine } from "@/mail/text"

type MessagePart = gmail_v1.Schema$MessagePart

const PLAIN_TEXT = "text/plain"
const HTML_TEXT = "text/html"
const HIDDEN_OPENING = /<(script|style|head)\b[^<>]*>/gi
const TAGS = /<[^<>]*>/g
const DECIMAL_ENTITY = /&#(\d+);/g
const HEX_ENTITY = /&#x([0-9a-f]+);/gi
const LAST_CODE_POINT = 0x10ffff
const SURROGATES = { first: 0xd800, last: 0xdfff }
const NAMED_ENTITIES: ReadonlyArray<[RegExp, string]> = [
  [/&nbsp;/gi, " "],
  [/&lt;/gi, "<"],
  [/&gt;/gi, ">"],
  [/&quot;/gi, '"'],
  [/&apos;/gi, "'"],
  [/&amp;/gi, "&"],
]

function allParts(part: MessagePart): Array<MessagePart> {
  return [part, ...(part.parts ?? []).flatMap(allParts)]
}

function textsOf(parts: Array<MessagePart>, mimeType: string) {
  return parts
    .filter((part) => part.mimeType === mimeType && !part.filename && part.body?.data)
    .map((part) => Buffer.from(part.body?.data ?? "", "base64url").toString("utf8").slice(0, BODY_SOURCE_MAX_CHARS))
}

function withoutHidden(html: string) {
  const opening = new RegExp(HIDDEN_OPENING)
  const kept: Array<string> = []
  let from = 0
  for (let match = opening.exec(html); match; match = opening.exec(html)) {
    kept.push(html.slice(from, match.index))
    const closing = new RegExp(`</${match[1]}[^<>]*>`, "gi")
    closing.lastIndex = opening.lastIndex
    if (!closing.exec(html)) return kept.join(" ")
    from = closing.lastIndex
    opening.lastIndex = from
  }
  kept.push(html.slice(from))
  return kept.join(" ")
}

function isCharacter(value: number) {
  const surrogate = value >= SURROGATES.first && value <= SURROGATES.last
  return Number.isInteger(value) && value >= 0 && value <= LAST_CODE_POINT && !surrogate
}

function codePoint(digits: string, radix: number) {
  const value = parseInt(digits, radix)
  return isCharacter(value) ? String.fromCodePoint(value) : " "
}

function htmlText(html: string) {
  const text = withoutHidden(html)
    .replace(TAGS, " ")
    .replace(DECIMAL_ENTITY, (_, digits: string) => codePoint(digits, 10))
    .replace(HEX_ENTITY, (_, digits: string) => codePoint(digits, 16))
  return NAMED_ENTITIES.reduce((result, [entity, char]) => result.replace(entity, char), text)
}

export function messageBody(payload: MessagePart | undefined, max = BODY_MAX_CHARS): string {
  const parts = payload ? allParts(payload) : []
  const plain = oneLine(textsOf(parts, PLAIN_TEXT).join(" ").slice(0, BODY_SOURCE_MAX_CHARS))
  const html = textsOf(parts, HTML_TEXT).join(" ").slice(0, BODY_SOURCE_MAX_CHARS)
  const text = plain || oneLine(htmlText(html))
  return Array.from(text).slice(0, max).join("")
}
