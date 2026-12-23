import { createServerFn } from "@tanstack/react-start"
import { GIST_MAX_CHARS, MAX_REPLY_CHARS } from "@/config"
import type { ReplyComposer } from "@/mail/compose"

export interface ComposeRequest {
  mailId: string
  gist: string
  previous?: string
}

export function validateCompose(input: unknown): ComposeRequest {
  const request = input as { mailId?: unknown; gist?: unknown; previous?: unknown } | null
  if (typeof request?.mailId !== "string" || typeof request.gist !== "string") {
    throw new Error("Composing a reply needs a mailId and a gist")
  }
  if (Array.from(request.gist).length > GIST_MAX_CHARS) {
    throw new Error(`A gist can be at most ${GIST_MAX_CHARS} characters`)
  }
  const { mailId, gist, previous } = request
  if (previous === undefined) return { mailId, gist }
  if (typeof previous !== "string" || previous.length > MAX_REPLY_CHARS) {
    throw new Error(`The previous reply is a text of at most ${MAX_REPLY_CHARS} characters`)
  }
  return { mailId, gist, previous }
}

const composeFn = createServerFn({ method: "POST" })
  .validator(validateCompose)
  .handler(async ({ data }) => {
    const { composeStoredReply } = await import("@/ai/gmail")
    return composeStoredReply(data)
  })

export const aiRemoteComposer: ReplyComposer = {
  composeReply: async (mail, gist, previous) => {
    if (!gist.trim()) return mail.draft
    return composeFn({ data: previous === undefined ? { mailId: mail.id, gist } : { mailId: mail.id, gist, previous } })
  },
}
