import { createFileRoute } from "@tanstack/react-router"
import type {} from "@tanstack/react-start"
import { oauthStates } from "@/gmail/google"
import { createGoogleOAuthClient } from "@/gmail/oauth"
import { readGmailConfig } from "@/gmail/config"
import { startConnect } from "@/gmail/routes"

export const Route = createFileRoute("/api/accounts/connect")({
  server: {
    handlers: {
      GET: () =>
        startConnect(createGoogleOAuthClient(readGmailConfig()), oauthStates),
    },
  },
})
