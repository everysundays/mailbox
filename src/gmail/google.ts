import { createGmailApi } from "./api"
import type { AccountDeps } from "./accounts"
import type { GmailConfig } from "./config"
import { readGmailConfig } from "./config"
import { createOAuth2Client, createStateStore } from "./oauth"

export const oauthStates = createStateStore()

export function googleAccountDeps(
  config: GmailConfig = readGmailConfig()
): AccountDeps {
  return {
    config,
    apiFor: (tokens) => createGmailApi(createOAuth2Client(config, tokens)),
  }
}
