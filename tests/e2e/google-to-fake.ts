import http from "node:http"
import https from "node:https"

const GMAIL_HOST = "gmail.googleapis.com"
const FAKE_PORT = Number(process.env.FAKE_GMAIL_PORT)

function toFake(target: string | URL, options: http.RequestOptions = {}) {
  const url = new URL(target)
  if (url.hostname !== GMAIL_HOST)
    throw new Error(`the test may not reach ${url.hostname}`)
  return http.request({
    method: options.method,
    headers: options.headers,
    host: "127.0.0.1",
    port: FAKE_PORT,
    path: `${url.pathname}${url.search}`,
  })
}

https.request = toFake as unknown as typeof https.request
globalThis.fetch = async (target) => {
  throw new Error(`the test may not fetch ${String(target)}`)
}
