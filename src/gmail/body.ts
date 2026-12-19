import type { gmail_v1 } from "@googleapis/gmail"
import { BODY_MAX_CHARS } from "@/config"
import { oneLine } from "@/mail/text"

type MessagePart = gmail_v1.Schema$MessagePart

const PLAIN_TEXT = "text/plain"
const HTML_TEXT = "text/html"
const HIDDEN_ELEMENTS = /<(script|style|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi
const TAGS = /<[^>]*>/g
const NUMERIC_ENTITY = /&#(x?)([0-9a-f]+);/gi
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
    .map((part) => Buffer.from(part.body?.data ?? "", "base64url").toString("utf8"))
}

function htmlText(html: string) {
  const text = html
    .replace(HIDDEN_ELEMENTS, " ")
    .replace(TAGS, " ")
    .replace(NUMERIC_ENTITY, (_, hex: string, digits: string) =>
      String.fromCodePoint(parseInt(digits, hex ? 16 : 10))
    )
  return NAMED_ENTITIES.reduce((result, [entity, char]) => result.replace(entity, char), text)
}

export function messageBody(payload: MessagePart | undefined, max = BODY_MAX_CHARS): string {
  const parts = payload ? allParts(payload) : []
  const plain = oneLine(textsOf(parts, PLAIN_TEXT).join(" "))
  const text = plain || oneLine(textsOf(parts, HTML_TEXT).map(htmlText).join(" "))
  return Array.from(text).slice(0, max).join("")
}
