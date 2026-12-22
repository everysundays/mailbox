export interface AlertSubscription {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

export interface AlertSettings {
  publicKey: string | null
  savedFingerprint: string | null
}

const PUSH_SERVICES = [
  ".googleapis.com",
  ".google.com",
  ".push.apple.com",
  ".push.services.mozilla.com",
  ".notify.windows.com",
]
const MAX_ENDPOINT_CHARS = 2000
const PHONE_KEY = /^[\w-]{87}=?$/
const PHONE_SECRET = /^[\w-]{22}(==)?$/

function isPushAddress(value: unknown): value is string {
  if (typeof value !== "string" || value.length > MAX_ENDPOINT_CHARS)
    return false
  const url = URL.parse(value)
  return (
    url?.protocol === "https:" &&
    url.port === "" &&
    PUSH_SERVICES.some((service) => url.hostname.endsWith(service))
  )
}

function matches(value: unknown, pattern: RegExp): value is string {
  return typeof value === "string" && pattern.test(value)
}

export function validateSubscription(input: unknown): AlertSubscription {
  const value = input as {
    endpoint?: unknown
    keys?: { p256dh?: unknown; auth?: unknown }
  } | null
  const endpoint = value?.endpoint
  const p256dh = value?.keys?.p256dh
  const auth = value?.keys?.auth
  if (
    !isPushAddress(endpoint) ||
    !matches(p256dh, PHONE_KEY) ||
    !matches(auth, PHONE_SECRET)
  ) {
    throw new Error("Alerts need the push subscription of a phone")
  }
  return { endpoint, keys: { p256dh, auth } }
}
