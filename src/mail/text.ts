import { ASK_MAX_CHARS } from "@/config"

const ELLIPSIS = "…"

export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

export function shortenAsk(text: string, max = ASK_MAX_CHARS): string {
  const line = oneLine(text)
  const chars = Array.from(line)
  if (chars.length <= max) return line
  return chars.slice(0, max - ELLIPSIS.length).join("") + ELLIPSIS
}
