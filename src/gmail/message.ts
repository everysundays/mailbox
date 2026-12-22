export const INBOX_LABEL = "INBOX"
export const TRASH_LABEL = "TRASH"
export const SENT_LABEL = "SENT"
export const UNREAD_LABEL = "UNREAD"

const ADDRESS_IN_ANGLES = /<([^<>]+)>/g

export function senderAddress(from: string) {
  const match = [...from.matchAll(ADDRESS_IN_ANGLES)].at(-1)
  return (match ? match[1] : from).trim().toLowerCase()
}
