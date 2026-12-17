import { lookup } from "node:dns/promises"
import https from "node:https"
import type { LookupAddress } from "node:dns"
import { isPublicAddress, literalAddress, pinnedLookup } from "@/unsubscribe/address-guard"
import { ONE_CLICK_BODY } from "@/unsubscribe/headers"
import { OneClickError } from "@/unsubscribe/one-click-error"
import type { OneClickPost } from "@/unsubscribe/one-click-error"

export type ResolveAll = (hostname: string) => Promise<Array<LookupAddress>>

export type PostTransport = (url: URL, body: string, addresses: Array<LookupAddress>) => Promise<number>

export interface OneClickDeps {
  transport: PostTransport
  resolveAll: ResolveAll
}

const HTTPS = "https:"
const DEFAULT_PORT = ""
const FORM_CONTENT_TYPE = "application/x-www-form-urlencoded"
const OK_STATUS = { min: 200, max: 299 }
const REDIRECT_STATUS = { min: 300, max: 399 }

export const resolveWithDns: ResolveAll = (hostname) => lookup(hostname, { all: true })

function within(status: number, range: { min: number; max: number }) {
  return status >= range.min && status <= range.max
}

export function checkedUrl(raw: string): URL {
  if (!URL.canParse(raw)) throw new OneClickError("unsafe-url", "the unsubscribe URL does not parse")
  const url = new URL(raw)
  if (url.protocol !== HTTPS) throw new OneClickError("unsafe-url", `unsubscribe URL uses ${url.protocol}, only https is allowed`)
  if (url.username || url.password) throw new OneClickError("unsafe-url", "unsubscribe URL carries credentials")
  if (url.port !== DEFAULT_PORT) throw new OneClickError("unsafe-url", `unsubscribe URL uses port ${url.port}, only 443 is allowed`)
  return url
}

async function resolveHost(hostname: string, resolveAll: ResolveAll) {
  const literal = literalAddress(hostname)
  if (literal) return [literal]
  try {
    return await resolveAll(hostname)
  } catch (cause) {
    throw new OneClickError("network", `resolving unsubscribe host ${hostname} failed`, { cause })
  }
}

export async function publicAddresses(hostname: string, resolveAll: ResolveAll) {
  const addresses = await resolveHost(hostname, resolveAll)
  const blocked = addresses.find((a) => !isPublicAddress(a.address))
  if (addresses.length === 0 || blocked) {
    throw new OneClickError("blocked-host", `unsubscribe host ${hostname} resolves to a non-public address ${blocked?.address ?? "(none)"}`)
  }
  return addresses
}

function assertAccepted(status: number, url: URL) {
  if (within(status, OK_STATUS)) return
  if (within(status, REDIRECT_STATUS)) {
    throw new OneClickError("redirect", `unsubscribe host ${url.hostname} answered ${status}, redirects are not followed`)
  }
  throw new OneClickError("http-status", `unsubscribe host ${url.hostname} answered ${status}`)
}

export function createOneClickPost({ transport, resolveAll }: OneClickDeps): OneClickPost {
  return async (raw) => {
    const url = checkedUrl(raw)
    const addresses = await publicAddresses(url.hostname, resolveAll)
    assertAccepted(await transport(url, ONE_CLICK_BODY, addresses), url)
  }
}

export function httpsTransport(timeoutMs: number): PostTransport {
  return (url, body, addresses) =>
    new Promise((resolve, reject) => {
      const signal = AbortSignal.timeout(timeoutMs)
      const request = https.request(
        url,
        {
          method: "POST",
          headers: { "Content-Type": FORM_CONTENT_TYPE, "Content-Length": Buffer.byteLength(body) },
          lookup: pinnedLookup(addresses),
          agent: false,
          signal,
        },
        (response) => {
          response.resume()
          resolve(response.statusCode ?? 0)
        }
      )
      request.on("error", (cause) =>
        reject(
          new OneClickError(signal.aborted ? "timeout" : "network", `posting one-click unsubscribe to ${url.hostname} failed`, {
            cause,
          })
        )
      )
      request.end(body)
    })
}

export function defaultOneClickPost(timeoutMs: number): OneClickPost {
  return createOneClickPost({ transport: httpsTransport(timeoutMs), resolveAll: resolveWithDns })
}
