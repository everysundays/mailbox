import { useState } from "react"
import { COPY } from "@/home/copy"
import { formatCount } from "@/home/format"
import type { MailNote } from "@/home/use-mail-list"
import type { DroppedSender, EmptiedSender, MailSource, NewSender, SenderChoice, SenderMail } from "@/mail/source"
import { UNSUBSCRIBE_COPY } from "@/unsubscribe/copy"
import { unsubscribedCount } from "@/unsubscribe/model"

export type SenderMove = SenderChoice | "empty"

export interface OpenSender {
  id: string
  mails?: Array<SenderMail>
  loading?: boolean
  failed?: boolean
}

export interface ChoiceNote {
  senderName: string
  dropped?: DroppedSender
}

interface EmptyNote {
  sender: NewSender
  text: string
  detail?: string
  emptied?: EmptiedSender
}

interface TopList {
  addRaised: (senderId: string) => Promise<void>
  hide: (mailIds: Array<string>) => void
  unhide: (mailIds: Array<string>) => void
}

function needsNote({ outcomes, kept }: DroppedSender) {
  return kept > 0 || unsubscribedCount(outcomes) < outcomes.length
}

function emptiedText({ name }: NewSender, { ids, left }: EmptiedSender) {
  if (left > 0) return ids.length > 0 ? COPY.emptiedPartly(name, formatCount(ids.length)) : COPY.trashFailed(name)
  return ids.length > 0 ? COPY.emptied(name, formatCount(ids.length)) : COPY.nothingEmptied(name)
}

const withoutMails = (sender: NewSender, ids: Array<string>): NewSender => ({
  ...sender,
  count: sender.count - ids.length,
  newest: sender.newest.filter(({ id }) => !ids.includes(id)),
})

const emptyNoteOf = (sender: NewSender, emptied: EmptiedSender): EmptyNote => ({
  sender,
  emptied,
  text: emptiedText(sender, emptied),
  detail: emptied.kept > 0 ? UNSUBSCRIBE_COPY.mailsKept(formatCount(emptied.kept)) : undefined,
})

export function useNewSenders(loaded: Array<NewSender>, source: MailSource, top: TopList) {
  const [listing, setListing] = useState({ loaded, senders: loaded })
  const [decided, setDecided] = useState<Array<string>>([])
  const [open, setOpen] = useState<OpenSender>()
  const [running, setRunning] = useState<SenderMove | "refill">()
  const [note, setNote] = useState<ChoiceNote>()
  const [emptyNote, setEmptyNote] = useState<EmptyNote>()

  const listed = listing.loaded === loaded ? listing.senders : loaded
  const senders = listed.filter(({ id }) => !decided.includes(id))

  const show = (next: OpenSender) => setOpen((current) => (current?.id === next.id ? next : current))
  const close = (senderId: string) => setOpen((current) => (current?.id === senderId ? undefined : current))
  const changeListed = (change: (senders: Array<NewSender>) => Array<NewSender>) =>
    setListing((now) => ({ loaded, senders: change(now.loaded === loaded ? now.senders : loaded) }))

  const toggle = (id: string) => setOpen(open?.id === id ? undefined : { id })

  const showAll = async (id: string) => {
    show({ id, loading: true })
    try {
      show({ id, mails: await source.senderMails(id) })
    } catch (cause) {
      show({ id, failed: true })
      console.error(new Error("opening the mail of a new sender failed", { cause }))
    }
  }

  const readAgain = async (staying?: NewSender) => {
    try {
      const fresh = await source.newSenders()
      const isMissing = staying && !fresh.some(({ id }) => id === staying.id)
      changeListed(() => (isMissing ? [staying, ...fresh] : fresh))
    } catch (cause) {
      console.error(new Error("reading the new senders again failed", { cause }))
    }
  }

  const save = async (senderId: string, choice: SenderChoice) => {
    if (choice === "drop") return source.dropSender(senderId)
    await source.saveSenderRules([{ senderId, rule: choice }])
    return undefined
  }

  const choose = async (sender: NewSender, choice: SenderChoice) => {
    try {
      const dropped = await save(sender.id, choice)
      setNote(dropped && needsNote(dropped) ? { senderName: sender.name, dropped } : undefined)
      if (choice === "person") await top.addRaised(sender.id)
      setDecided((ids) => [...ids, sender.id])
      close(sender.id)
    } catch (cause) {
      setNote({ senderName: sender.name })
      console.error(new Error(`saving the choice ${choice} for a new sender failed`, { cause }))
    }
  }

  const empty = async (sender: NewSender) => {
    try {
      const emptied = await source.emptySender(sender.id)
      setEmptyNote(emptyNoteOf(sender, emptied))
      top.hide(emptied.ids)
      const isEmpty = emptied.kept + emptied.left === 0
      if (emptied.ids.length === 0 && !isEmpty) return
      const rest = withoutMails(sender, emptied.ids)
      const remaining = isEmpty ? [] : [rest]
      changeListed((all) => all.flatMap((one) => (one.id === sender.id ? remaining : [one])))
      close(sender.id)
      await readAgain(emptied.left > 0 ? rest : undefined)
    } catch (cause) {
      setEmptyNote({ sender, text: COPY.trashFailed(sender.name) })
      console.error(new Error("trashing all mail of a new sender failed", { cause }))
      await readAgain()
    }
  }

  const move = async (sender: NewSender, next: SenderMove) => {
    setRunning(next)
    setNote(undefined)
    setEmptyNote(undefined)
    await (next === "empty" ? empty(sender) : choose(sender, next))
    setRunning(undefined)
  }

  const refill = async (sender: NewSender, emptied: EmptiedSender) => {
    setRunning("refill")
    setEmptyNote({ sender, text: COPY.refilling(sender.name) })
    const failed: EmptyNote = { sender, emptied, text: COPY.restoreFailed(sender.name) }
    try {
      const { ids, left } = await source.refillSender(emptied)
      top.unhide(emptied.inboxIds.filter((id) => ids.includes(id)))
      setEmptyNote(left > 0 ? failed : undefined)
      if (left === 0) changeListed((all) => [sender, ...all.filter(({ id }) => id !== sender.id)])
    } catch (cause) {
      setEmptyNote(failed)
      console.error(new Error("bringing the mail of a new sender back failed", { cause }))
    }
    await readAgain()
    setRunning(undefined)
  }

  const bringBack = async (senderId: string) => {
    setDecided((ids) => ids.filter((id) => id !== senderId))
    await readAgain()
  }

  const { emptied } = emptyNote ?? {}
  const canUndo = emptied !== undefined && emptied.ids.length > 0 && running === undefined
  const emptiedNote: MailNote | undefined = emptyNote && {
    id: `emptied ${emptyNote.sender.id} ${emptyNote.text}`,
    text: emptyNote.text,
    detail: emptyNote.detail,
    close: () => setEmptyNote(undefined),
    undo: canUndo ? () => void refill(emptyNote.sender, emptied) : undefined,
  }

  return {
    senders,
    open,
    running,
    note,
    emptiedNote,
    toggle,
    showAll,
    move,
    bringBack,
    closeNote: () => setNote(undefined),
  }
}
