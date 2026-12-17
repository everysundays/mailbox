import { ASK_MAX_CHARS } from "@/config"

const ELLIPSIS = "…"

export function shortenAsk(text: string, max = ASK_MAX_CHARS): string {
  const oneLine = text.replace(/\s+/g, " ").trim()
  const chars = Array.from(oneLine)
  if (chars.length <= max) return oneLine
  return chars.slice(0, max - ELLIPSIS.length).join("") + ELLIPSIS
}
