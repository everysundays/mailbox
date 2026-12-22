import dns from "node:dns/promises"
import http from "node:http"
import https from "node:https"
import { syncBuiltinESMExports } from "node:module"

const GMAIL_HOST = "gmail.googleapis.com"
const UNSUBSCRIBE_HOST = "stop.letters.example.test"
const PUBLIC_ADDRESS = { address: "93.184.215.14", family: 4 }
const FAKE_PORT = Number(process.env.FAKE_GMAIL_PORT)

function toFake(
  target: string | URL,
  options: http.RequestOptions = {},
  onReply?: (response: http.IncomingMessage) => void
) {
  const url = new URL(target)
  if (url.hostname !== GMAIL_HOST && url.hostname !== UNSUBSCRIBE_HOST)
    throw new Error(`the test may not reach ${url.hostname}`)
  return http.request(
    {
      method: options.method,
      headers: options.headers,
      host: "127.0.0.1",
      port: FAKE_PORT,
      path: `${url.pathname}${url.search}`,
    },
    onReply
  )
}

https.request = toFake as unknown as typeof https.request
dns.lookup = (async (hostname: string) => {
  if (hostname !== UNSUBSCRIBE_HOST) throw new Error(`the test may not look up ${hostname}`)
  return [PUBLIC_ADDRESS]
}) as unknown as typeof dns.lookup
syncBuiltinESMExports()
globalThis.fetch = async (target) => {
  throw new Error(`the test may not fetch ${String(target)}`)
}
