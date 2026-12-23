import { useEffect, useEffectEvent, useRef, useState } from "react"
import { DRAFT_DELAY_MS } from "@/config"
import type { ReplyComposer } from "@/mail/compose"
import type { PersonMail } from "@/mail/source"

export type ReplyDraft =
  | { state: "none" }
  | { state: "writing" | "failed"; previous?: string }
  | { state: "ready"; text: string }

export function useReplyDraft(mail: PersonMail, composer: ReplyComposer, away: boolean) {
  const [gist, setGist] = useState("")
  const [draft, setDraft] = useState<ReplyDraft>({ state: "none" })
  const lastRequest = useRef(0)

  const write = async (previous?: string) => {
    const request = ++lastRequest.current
    const show = (next: ReplyDraft) => request === lastRequest.current && setDraft(next)
    show({ state: "writing", previous })
    try {
      show({ state: "ready", text: await composer.composeReply(mail, gist, previous) })
    } catch (cause) {
      show({ state: "failed", previous })
      console.error(new Error(`composeReply failed for mail ${mail.id}`, { cause }))
    }
  }

  const writeFirst = useEffectEvent(() => {
    if (draft.state === "none") void write()
  })
  useEffect(() => {
    if (away || !gist.trim()) return
    const pause = setTimeout(() => writeFirst(), DRAFT_DELAY_MS)
    return () => clearTimeout(pause)
  }, [gist, away])

  const type = (text: string) => {
    lastRequest.current += 1
    setGist(text)
    setDraft({ state: "none" })
  }

  const writeAgain = () => {
    if (draft.state === "none") return
    void write(draft.state === "ready" ? draft.text : draft.previous)
  }

  return { gist, draft, type, writeAgain }
}
