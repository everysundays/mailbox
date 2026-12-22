import { useState } from "react"
import type { DroppedSender, MailSource, NewSender, SenderChoice, SenderMail } from "@/mail/source"
import { unsubscribedCount } from "@/unsubscribe/model"

export interface OpenSender {
  id: string
  mails?: Array<SenderMail>
  failed?: boolean
}

export interface ChoiceNote {
  senderName: string
  dropped?: DroppedSender
}

function needsNote({ outcomes, kept }: DroppedSender) {
  return kept > 0 || unsubscribedCount(outcomes) < outcomes.length
}

export function useNewSenders(
  listed: Array<NewSender>,
  source: MailSource,
  onPerson: (mailIds: Array<string>) => Promise<void>
) {
  const [decided, setDecided] = useState<Array<string>>([])
  const [open, setOpen] = useState<OpenSender>()
  const [running, setRunning] = useState<SenderChoice>()
  const [note, setNote] = useState<ChoiceNote>()

  const senders = listed.filter(({ id }) => !decided.includes(id))

  const show = (next: OpenSender) => setOpen((current) => (current?.id === next.id ? next : current))

  const toggle = async (id: string) => {
    if (open?.id === id) return setOpen(undefined)
    setOpen({ id })
    try {
      show({ id, mails: await source.senderMails(id) })
    } catch (cause) {
      show({ id, failed: true })
      console.error(new Error("opening the mail of a new sender failed", { cause }))
    }
  }

  const save = async (senderId: string, choice: SenderChoice) => {
    if (choice === "drop") return source.dropSender(senderId)
    await source.saveSenderRules([{ senderId, rule: choice }])
    return undefined
  }

  const choose = async (sender: NewSender, choice: SenderChoice) => {
    setRunning(choice)
    try {
      const dropped = await save(sender.id, choice)
      setNote(dropped && needsNote(dropped) ? { senderName: sender.name, dropped } : undefined)
      if (choice === "person") await onPerson(open?.mails?.map((mail) => mail.id) ?? [])
      setDecided((ids) => [...ids, sender.id])
      setOpen((current) => (current?.id === sender.id ? undefined : current))
    } catch (cause) {
      setNote({ senderName: sender.name })
      console.error(new Error(`saving the choice ${choice} for a new sender failed`, { cause }))
    } finally {
      setRunning(undefined)
    }
  }

  return { senders, open, running, note, toggle, choose, closeNote: () => setNote(undefined) }
}
