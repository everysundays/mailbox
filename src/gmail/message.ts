export const INBOX_LABEL = "INBOX"
export const TRASH_LABEL = "TRASH"
export const SENT_LABEL = "SENT"
export const UNREAD_LABEL = "UNREAD"

const QUOTED_OR_COMMENT =
  /("(?:\\.|[^"\\])*"(?:@[^\s<>(),;"]+)?)|\((?:\\.|[^()\\])*\)/gs
const DISPLAY_NAME = /"(?:\\.|[^"\\])*"(?!@)/gs
const ENTRY = /(?:"(?:\\.|[^"\\])*"|[^",;])+/gs
const ANGLED = /<([^<>]+)>/
const ADDRESS =
  /(?:"(?:\\.|[^"\\])*"|(?<![^\s<>(),;:"])[^\s<>(),;:"@]+)@[^\s<>(),;:"]+/gs
const MAX_READ_CHARS = 10_000
const APOSTROPHES_AROUND = /^'|'$/g
const ONE_SENDER = /^[^<>"()]*(?:<[^<>"()]*>)?[^<>"()]*$/s

function withoutComments(header: string) {
  return header.replace(
    QUOTED_OR_COMMENT,
    (_, quoted?: string) => quoted ?? " "
  )
}

function entryAddress(entry: string) {
  const text = entry.replace(DISPLAY_NAME, " ")
  return ANGLED.exec(text)?.[1].trim() || text.match(ADDRESS)?.[0]
}

export function senderAddress(from: string) {
  const readable = from.slice(0, MAX_READ_CHARS)
  const entries = withoutComments(readable).match(ENTRY) ?? []
  const first = entries.map(entryAddress).find((address) => address)
  return (first ?? from.trim()).toLowerCase()
}

export function onlySender(from: string) {
  if (from.length > MAX_READ_CHARS) return undefined
  const text = withoutComments(from).replace(DISPLAY_NAME, " ")
  if (!ONE_SENDER.test(text)) return undefined
  const addresses = (text.match(ADDRESS) ?? []).map((address) =>
    address.replace(APOSTROPHES_AROUND, "").toLowerCase()
  )
  if (new Set(addresses).size !== 1) return undefined
  const [address] = addresses
  const named = text.includes("<")
  return named || text.trim().toLowerCase() === address ? address : undefined
}
