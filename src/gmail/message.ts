export const INBOX_LABEL = "INBOX"
export const TRASH_LABEL = "TRASH"
export const SENT_LABEL = "SENT"
export const UNREAD_LABEL = "UNREAD"

const HEADER_PART = /"[^"\\]*(?:\\.[^"\\]*)*"|[(),;<>]|\s+|\\.|[^"(),;<>\\\s]+|./sy
const COMMENT_PART = /[()]|\\.|[^()\\]+|./sy
const QUOTED = /^".*"$/s
const BETWEEN_WORDS = /^[\s()]+$/
const BARE_ADDRESS = /^.+@.+$/s

function partsOutsideComments(header: string) {
  const parts: string[] = []
  let depth = 0
  let at = 0
  let openedAt = 0
  let allClosed = true
  while (at < header.length) {
    const pattern = depth > 0 ? COMMENT_PART : HEADER_PART
    pattern.lastIndex = at
    const part = pattern.exec(header)?.[0] ?? header.slice(at)
    if (part === "(" && allClosed) {
      if (depth === 0) openedAt = at
      depth += 1
    } else if (depth === 0) parts.push(part)
    else if (part === ")") depth -= 1
    at += part.length
    if (at === header.length && depth > 0) {
      at = openedAt
      depth = 0
      allClosed = false
    }
  }
  return parts
}

export function addressesIn(header: string) {
  const parts = partsOutsideComments(header)
  const addresses: string[] = []
  let angled: string[] = []
  let bare: string[] = []
  let word = ""
  let inAngles: string | undefined
  const endWord = () => {
    if (BARE_ADDRESS.test(word)) bare.push(word)
    word = ""
  }
  const endEntry = () => {
    endWord()
    for (const address of angled.length > 0 ? angled : bare) addresses.push(address)
    angled = []
    bare = []
  }
  parts.forEach((part, index) => {
    if (part === "<") {
      endWord()
      inAngles = ""
    } else if (part === ">") {
      endWord()
      if (inAngles?.trim()) angled.push(inAngles.trim())
      inAngles = undefined
    } else if (inAngles !== undefined) inAngles += part
    else if (part === "," || part === ";") endEntry()
    else if (BETWEEN_WORDS.test(part)) endWord()
    else if (!QUOTED.test(part) || parts.at(index + 1)?.startsWith("@")) word += part
  })
  endEntry()
  return addresses.map((address) => address.toLowerCase())
}

export function senderAddress(from: string) {
  return addressesIn(from).at(0) ?? from.trim().toLowerCase()
}

export function onlySender(from: string) {
  const addresses = addressesIn(from)
  return addresses.length === 1 ? addresses[0] : undefined
}
