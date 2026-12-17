import { randomBytes } from "node:crypto"
import { OAuth2Client } from "google-auth-library"
import type { GmailConfig } from "./config"
import { GMAIL_SCOPES, assertOAuthConfigured } from "./config"
import type { StoredTokens } from "./tokens"

const STATE_BYTES = 32
export const STATE_TTL_MS = 10 * 60 * 1000

export interface OAuthClient {
  authUrl: (state: string) => string
  exchangeCode: (code: string) => Promise<StoredTokens>
}

export function createOAuth2Client(config: GmailConfig, tokens?: StoredTokens) {
  assertOAuthConfigured(config)
  const client = new OAuth2Client({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri,
  })
  if (tokens) client.setCredentials(tokens)
  return client
}

export function createGoogleOAuthClient(config: GmailConfig): OAuthClient {
  const client = createOAuth2Client(config)
  return {
    authUrl: (state) =>
      client.generateAuthUrl({
        access_type: "offline",
        prompt: "consent select_account",
        include_granted_scopes: false,
        scope: GMAIL_SCOPES,
        state,
      }),
    async exchangeCode(code) {
      const { tokens } = await client.getToken(code)
      return tokens
    },
  }
}

export interface StateStore {
  issue: () => string
  consume: (state: string | null) => boolean
}

export function createStateStore(now: () => number = Date.now): StateStore {
  const issued = new Map<string, number>()
  const dropExpired = () => {
    for (const [state, expiresAt] of issued) {
      if (expiresAt <= now()) issued.delete(state)
    }
  }
  return {
    issue() {
      dropExpired()
      const state = randomBytes(STATE_BYTES).toString("base64url")
      issued.set(state, now() + STATE_TTL_MS)
      return state
    },
    consume(state) {
      dropExpired()
      if (!state || !issued.has(state)) return false
      issued.delete(state)
      return true
    },
  }
}
