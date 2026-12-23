import { useEffect, useRef, useState } from "react"
import { DRAFT_DELAY_MS } from "@/config"
import type { ReplyComposer } from "@/mail/compose"
import type { PersonMail } from "@/mail/source"

export type ReplyDraft =
  | { state: "none" }
  | { state: "writing" | "failed"; previous?: string }
  | { state: "ready"; text: string }

export function useReplyDraft(mail: PersonMail, composer: ReplyComposer) {
  const [gist, setGist] = useState("")
  const [draft, setDraft] = useState<ReplyDraft>({ state: "none" })
  const lastRequest = useRef(0)
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(pause.current), [])

  const write = async (text: string, previous?: string) => {
    const request = ++lastRequest.current
    const show = (next: ReplyDraft) => request === lastRequest.current && setDraft(next)
    show({ state: "writing", previous })
    try {
      show({ state: "ready", text: await composer.composeReply(mail, text, previous) })
    } catch (cause) {
      show({ state: "failed", previous })
      console.error(new Error(`composeReply failed for mail ${mail.id}`, { cause }))
    }
  }

  const type = (text: string) => {
    lastRequest.current += 1
    clearTimeout(pause.current)
    setGist(text)
    setDraft({ state: "none" })
    if (text.trim()) pause.current = setTimeout(() => void write(text), DRAFT_DELAY_MS)
  }

  const writeAgain = () => {
    if (draft.state === "none") return
    void write(gist, draft.state === "ready" ? draft.text : draft.previous)
  }

  return { gist, draft, type, writeAgain }
}
