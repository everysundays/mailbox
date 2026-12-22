import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto"

export interface AlertKeys {
  publicKey: string
  privateKey: string
}

export interface WatcherOrder {
  method: string
  fingerprint: string
}

const SCHEME = "Mailbox-Watcher"
const HEADER = new RegExp(`^${SCHEME} (\\d+)\\.([\\w-]+)$`)
const MAX_ORDER_AGE_MS = 5 * 60_000
const COORDINATE_BYTES = 32
const UNCOMPRESSED_POINT_BYTES = 1 + 2 * COORDINATE_BYTES
const DIGEST = "sha256"

function publicJwk(publicKey: string) {
  const point = Buffer.from(publicKey, "base64url")
  if (point.length !== UNCOMPRESSED_POINT_BYTES)
    throw new Error("The alert public key is not a P-256 key")
  return {
    kty: "EC",
    crv: "P-256",
    x: point.subarray(1, 1 + COORDINATE_BYTES).toString("base64url"),
    y: point.subarray(1 + COORDINATE_BYTES).toString("base64url"),
  }
}

function orderText({ method, fingerprint }: WatcherOrder, sentAt: number) {
  return Buffer.from([SCHEME, method, fingerprint, sentAt].join("\n"))
}

export function signOrder(
  { publicKey, privateKey }: AlertKeys,
  order: WatcherOrder,
  now = Date.now()
) {
  const key = createPrivateKey({
    format: "jwk",
    key: { ...publicJwk(publicKey), d: privateKey },
  })
  const signature = sign(DIGEST, orderText(order, now), key)
  return `${SCHEME} ${now}.${signature.toString("base64url")}`
}

export function isSignedOrder(
  publicKey: string,
  order: WatcherOrder,
  header: string | null,
  now = Date.now()
) {
  const [, sentAt, signature] = HEADER.exec(header ?? "") ?? []
  if (!signature || Math.abs(now - Number(sentAt)) > MAX_ORDER_AGE_MS)
    return false
  const key = createPublicKey({ format: "jwk", key: publicJwk(publicKey) })
  return verify(
    DIGEST,
    orderText(order, Number(sentAt)),
    key,
    Buffer.from(signature, "base64url")
  )
}
