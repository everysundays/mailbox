import { useRef, useState } from "react"
import type { FinanceDocument, MailSource } from "@/mail/source"

export function useFinanceSearch(source: MailSource, initial: Array<FinanceDocument>, kind?: string) {
  const [text, setText] = useState("")
  const [docs, setDocs] = useState(initial)
  const latest = useRef(text)

  const search = async (next: string) => {
    setText(next)
    latest.current = next
    try {
      const found = await source.financeDocuments({ kind, text: next })
      if (latest.current !== next) return
      setDocs(found)
    } catch (cause) {
      console.error(new Error(`searching finance documents for "${next}" in ${kind ?? "every kind"} failed`, { cause }))
    }
  }

  return { text, docs, search }
}
