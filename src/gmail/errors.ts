const HTTP_UNAUTHORIZED = 401
const HTTP_NOT_FOUND = 404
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

export function isHistoryExpired(error: unknown) {
  return statusOf(error) === HTTP_NOT_FOUND
}

export function isNotFound(error: unknown) {
  return statusOf(error) === HTTP_NOT_FOUND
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

export function describeError(error: unknown) {
  if (error instanceof Error) return error.message
  return String(error)
}
