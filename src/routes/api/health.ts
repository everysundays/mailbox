import { createFileRoute } from "@tanstack/react-router"
import type {} from "@tanstack/react-start"
import { readGmailConfig } from "@/gmail/config"
import { healthReport, healthResponse } from "@/health/report"

const BUILT_COMMIT = String(import.meta.env.MAILBOX_COMMIT)

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: () => healthResponse(healthReport(readGmailConfig(), BUILT_COMMIT)),
    },
  },
})
