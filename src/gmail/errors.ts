const HTTP_UNAUTHORIZED = 401
const HTTP_FORBIDDEN = 403
const HTTP_NOT_FOUND = 404
const HTTP_TOO_MANY_REQUESTS = 429
const USAGE_LIMITS_DOMAIN = "usageLimits"
const AUTH_ERROR_CODES = new Set([
  "invalid_grant",
  "invalid_token",
  "unauthorized_client",
])

interface ErrorShape {
  status?: number
  code?: number | string
  message?: string
  response?: { status?: number; data?: { error?: unknown } }
}

function shapeOf(error: unknown): ErrorShape {
  if (typeof error !== "object" || error === null) return {}
  return error
}

export function statusOf(error: unknown) {
  const shape = shapeOf(error)
  if (typeof shape.status === "number") return shape.status
  if (typeof shape.response?.status === "number") return shape.response.status
  if (typeof shape.code === "number") return shape.code
  return undefined
}

function oauthErrorCode(error: unknown) {
  const data = shapeOf(error).response?.data?.error
  if (typeof data === "string") return data
  const message = shapeOf(error).message ?? ""
  return [...AUTH_ERROR_CODES].find((code) => message.includes(code))
}

export function isNotFound(error: unknown) {
  return statusOf(error) === HTTP_NOT_FOUND
}

function errorDomains(error: unknown) {
  const body = shapeOf(error).response?.data?.error as
    | { errors?: Array<{ domain?: string }> }
    | string
    | undefined
  return typeof body === "object" ? (body.errors ?? []).map(({ domain }) => domain) : []
}

export function isRateLimited(error: unknown) {
  const status = statusOf(error)
  if (status === HTTP_TOO_MANY_REQUESTS) return true
  return status === HTTP_FORBIDDEN && errorDomains(error).includes(USAGE_LIMITS_DOMAIN)
}

export function authFailureReason(error: unknown): string | undefined {
  const code = oauthErrorCode(error)
  if (code && AUTH_ERROR_CODES.has(code)) {
    return `Google refused the saved token (${code}): it expired or access was revoked`
  }
  if (statusOf(error) === HTTP_UNAUTHORIZED) {
    return "Google answered 401 Unauthorized for the saved token"
  }
  return undefined
}

export function refusesEveryMessage(error: unknown) {
  const status = statusOf(error)
  return (
    status === HTTP_FORBIDDEN ||
    status === HTTP_TOO_MANY_REQUESTS ||
    authFailureReason(error) !== undefined
  )
}

export function isSignedOut(error: unknown): boolean {
  if (authFailureReason(error) !== undefined) return true
  return error instanceof Error && error.cause !== undefined && isSignedOut(error.cause)
}

export function stopsAccount(error: unknown) {
  return isRateLimited(error) || isSignedOut(error)
}

const ADDRESS_PATTERN = /[^\s<>"'@]+@[^\s<>"'@]+\.[^\s<>"'@]+/g
const TOKEN_PATTERN = /\b(?:ya29\.|1\/\/)[\w.-]+/g

function redact(text: string) {
  return text
    .replace(ADDRESS_PATTERN, "[address]")
    .replace(TOKEN_PATTERN, "[token]")
}

function messageOf(error: unknown) {
  if (error instanceof Error) return error.message
  return String(error)
}

export function causeChain(error: unknown) {
  const messages: string[] = []
  const seen = new Set<unknown>()
  let current: unknown = error
  while (current !== undefined && !seen.has(current)) {
    seen.add(current)
    messages.push(redact(messageOf(current)))
    current = current instanceof Error ? current.cause : undefined
  }
  return messages.join(" <- ")
}
