import { timingSafeEqual } from "node:crypto"
import { appPath } from "@/base-path"
import type { AccountDeps } from "./accounts"
import { connectAccount, syncAccount } from "./accounts"
import { causeChain } from "./errors"
import type { OAuthClient, StateStore } from "./oauth"
import { STATE_TTL_MS } from "./oauth"

const HTTP_FOUND = 302
const HTTP_BAD_REQUEST = 400
const HTTP_BAD_GATEWAY = 502
const AFTER_CONNECT_PATH = appPath("/settings")
const MS_PER_SECOND = 1000
export const STATE_COOKIE = "mailbox_oauth_state"
const STATE_COOKIE_PATH = appPath("/api/accounts")

function stateCookie(value: string, maxAgeSeconds: number) {
  return [
    `${STATE_COOKIE}=${value}`,
    `Path=${STATE_COOKIE_PATH}`,
    `Max-Age=${maxAgeSeconds}`,
    "HttpOnly",
    "SameSite=Lax",
  ].join("; ")
}

function redirect(location: string, cookie: string) {
  return new Response(null, {
    status: HTTP_FOUND,
    headers: { Location: location, "Set-Cookie": cookie },
  })
}

function badRequest(message: string) {
  return new Response(message, {
    status: HTTP_BAD_REQUEST,
    headers: { "Set-Cookie": stateCookie("", 0) },
  })
}

function cookieValue(request: Request, name: string) {
  const header = request.headers.get("Cookie") ?? ""
  const prefix = `${name}=`
  const pair = header
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
  return pair?.slice(prefix.length)
}

function sameState(cookie: string | undefined, query: string | null) {
  if (!cookie || !query) return false
  const a = Buffer.from(cookie)
  const b = Buffer.from(query)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function startConnect(oauth: OAuthClient, states: StateStore) {
  const state = states.issue()
  const maxAge = Math.floor(STATE_TTL_MS / MS_PER_SECOND)
  return redirect(oauth.authUrl(state), stateCookie(state, maxAge))
}

function syncInBackground(task: Promise<unknown>) {
  task.catch((error: unknown) => {
    console.error("First sync of a new Gmail account failed:", causeChain(error))
  })
}

export async function finishConnect(
  request: Request,
  deps: AccountDeps,
  oauth: OAuthClient,
  states: StateStore,
  runLater: (task: Promise<unknown>) => void = syncInBackground
) {
  const params = new URL(request.url).searchParams
  const state = params.get("state")
  const boundToBrowser = sameState(cookieValue(request, STATE_COOKIE), state)
  if (!states.consume(state) || !boundToBrowser) {
    return badRequest("Sign-in link expired or was not started in this browser")
  }
  const code = params.get("code")
  if (!code) return badRequest("Google did not grant access")
  try {
    const accountId = await connectAccount(deps, oauth, code)
    runLater(syncAccount(deps, accountId))
    return redirect(AFTER_CONNECT_PATH, stateCookie("", 0))
  } catch (error) {
    console.error("Connecting a Gmail account failed:", causeChain(error))
    return new Response("Could not connect the account", {
      status: HTTP_BAD_GATEWAY,
      headers: { "Set-Cookie": stateCookie("", 0) },
    })
  }
}
