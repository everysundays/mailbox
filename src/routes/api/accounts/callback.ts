import { createFileRoute } from "@tanstack/react-router"
import type {} from "@tanstack/react-start"
import { googleAccountDeps, oauthStates } from "@/gmail/google"
import { createGoogleOAuthClient } from "@/gmail/oauth"
import { finishConnect } from "@/gmail/routes"

export const Route = createFileRoute("/api/accounts/callback")({
  server: {
    handlers: {
      GET: ({ request }) => {
        const deps = googleAccountDeps()
        return finishConnect(
          request,
          deps,
          createGoogleOAuthClient(deps.config),
          oauthStates
        )
      },
    },
  },
})
