import { isSignedOrder } from "./order"
import { forgetSubscription, loadPublicKey, loadSubscription } from "./saved"

const NO_STORE = { "Cache-Control": "no-store" }
const NO_CONTENT = 204
const UNAUTHORIZED = 401

function empty(status: number) {
  return new Response(null, { status, headers: NO_STORE })
}

export async function answerWatcher(
  request: Request,
  dataDir: string,
  now = Date.now()
) {
  const { method } = request
  const fingerprint = new URL(request.url).searchParams.get("fingerprint") ?? ""
  const publicKey = loadPublicKey(dataDir)
  const header = request.headers.get("authorization")
  if (
    !publicKey ||
    !isSignedOrder(publicKey, { method, fingerprint }, header, now)
  )
    return empty(UNAUTHORIZED)
  if (method === "DELETE") {
    await forgetSubscription(dataDir, fingerprint)
    return empty(NO_CONTENT)
  }
  const subscription = loadSubscription(dataDir)
  if (!subscription) return empty(NO_CONTENT)
  return Response.json(subscription, { headers: NO_STORE })
}
