import { useEffect, useState } from "react"
import { DRAFT_DELAY_MS } from "@/config"
import type { ReplyComposer } from "@/mail/compose"
import type { PersonMail } from "@/mail/source"

interface Written {
  gist: string
  draft: string
}

export function useReplyDraft(mail: PersonMail, composer: ReplyComposer) {
  const [gist, setGist] = useState("")
  const [written, setWritten] = useState<Written>({ gist: "", draft: mail.draft })

  useEffect(() => {
    if (gist === written.gist) return
    let current = true
    const timer = setTimeout(async () => {
      try {
        const draft = await composer.composeReply(mail, gist)
        if (current) setWritten({ gist, draft })
      } catch (cause) {
        console.error(new Error(`composeReply failed for mail ${mail.id}`, { cause }))
      }
    }, DRAFT_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [gist, written.gist, mail, composer])

  return { draft: written.draft, ready: gist === written.gist, setGist }
}
