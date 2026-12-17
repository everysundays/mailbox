import { createServerFn } from "@tanstack/react-start"
import { GIST_MAX_CHARS } from "@/config"
import type { ReplyComposer } from "@/mail/compose"

interface ComposeRequest {
  mailId: string
  gist: string
}

export function validateCompose(input: unknown): ComposeRequest {
  const request = input as { mailId?: unknown; gist?: unknown } | null
  if (typeof request?.mailId !== "string" || typeof request.gist !== "string") {
    throw new Error("Composing a reply needs a mailId and a gist")
  }
  if (Array.from(request.gist).length > GIST_MAX_CHARS) {
    throw new Error(`A gist can be at most ${GIST_MAX_CHARS} characters`)
  }
  return { mailId: request.mailId, gist: request.gist }
}

const composeFn = createServerFn({ method: "POST" })
  .validator(validateCompose)
  .handler(async ({ data }) => {
    const { composeStoredReply } = await import("@/ai/gmail")
    return composeStoredReply(data.mailId, data.gist)
  })

export const aiRemoteComposer: ReplyComposer = {
  composeReply: async (mail, gist) => {
    if (!gist.trim()) return mail.draft
    return composeFn({ data: { mailId: mail.id, gist } })
  },
}
