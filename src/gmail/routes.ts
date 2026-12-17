import type { AccountDeps } from "./accounts"
import { connectAccount, syncAccount } from "./accounts"
import type { OAuthClient, StateStore } from "./oauth"

const HTTP_FOUND = 302
const HTTP_BAD_REQUEST = 400
const HTTP_BAD_GATEWAY = 502
const AFTER_CONNECT_PATH = "/"

function redirect(location: string) {
  return new Response(null, {
    status: HTTP_FOUND,
    headers: { Location: location },
  })
}

export function startConnect(oauth: OAuthClient, states: StateStore) {
  return redirect(oauth.authUrl(states.issue()))
}

export async function finishConnect(
  request: Request,
  deps: AccountDeps,
  oauth: OAuthClient,
  states: StateStore
) {
  const params = new URL(request.url).searchParams
  if (!states.consume(params.get("state"))) {
    return new Response("Sign-in link expired or was not started here", {
      status: HTTP_BAD_REQUEST,
    })
  }
  const code = params.get("code")
  if (!code) {
    return new Response("Google did not grant access", {
      status: HTTP_BAD_REQUEST,
    })
  }
  try {
    const accountId = await connectAccount(deps, oauth, code)
    await syncAccount(deps, accountId)
    return redirect(AFTER_CONNECT_PATH)
  } catch (error) {
    console.error("Connecting a Gmail account failed", (error as Error).message)
    return new Response("Could not connect the account", {
      status: HTTP_BAD_GATEWAY,
    })
  }
}
