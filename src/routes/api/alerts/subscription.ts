import { createFileRoute } from "@tanstack/react-router"
import type {} from "@tanstack/react-start"
import { answerWatcher } from "@/alerts/watcher-orders"
import { readGmailConfig } from "@/gmail/config"

function answer({ request }: { request: Request }) {
  return answerWatcher(request, readGmailConfig().dataDir)
}

export const Route = createFileRoute("/api/alerts/subscription")({
  server: { handlers: { GET: answer, DELETE: answer } },
})
