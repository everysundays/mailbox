import type { UnsubscribeMethod } from "@/unsubscribe/model"

export const ONE_CLICK_BODY = "List-Unsubscribe=One-Click"

const BRACKETED_URI = /<([^>]*)>/g
const WHITESPACE = /\s+/g
const HTTPS = "https:"
const MAILTO = "mailto:"

function parseUri(raw: string): URL | undefined {
  const uri = raw.replace(WHITESPACE, "")
  return URL.canParse(uri) ? new URL(uri) : undefined
}

export function listUnsubscribeUris(listUnsubscribe: string): Array<URL> {
  return [...listUnsubscribe.matchAll(BRACKETED_URI)].flatMap(([, raw]) => {
    const uri = parseUri(raw)
    return uri ? [uri] : []
  })
}

export function isOneClickPost(listUnsubscribePost: string) {
  return listUnsubscribePost.trim() === ONE_CLICK_BODY
}

export function parseListUnsubscribe(listUnsubscribe: string, listUnsubscribePost: string): UnsubscribeMethod {
  const uris = listUnsubscribeUris(listUnsubscribe)
  const https = uris.find((uri) => uri.protocol === HTTPS)
  const mailto = uris.find((uri) => uri.protocol === MAILTO)
  if (https && isOneClickPost(listUnsubscribePost)) return { way: "one-click", url: https.href }
  if (mailto) return { way: "mail", url: mailto.href }
  if (https) return { way: "link", url: https.href }
  return { way: "none" }
}
