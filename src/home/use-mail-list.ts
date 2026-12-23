import { useRef, useState } from "react"
import { COPY } from "@/home/copy"
import { thaiDay } from "@/mail/day"
import type { MailSource, PersonMail } from "@/mail/source"

interface OpenedMail {
  id: string
  low: boolean
}

export interface MailNote {
  text: string
  undo?: () => void
}

export function useMailList(loaded: Array<PersonMail>, source: MailSource) {
  const [current, setCurrent] = useState({ loaded, mails: loaded })
  const [gone, setGone] = useState<Array<string>>([])
  const [returnDays, setReturnDays] = useState<Record<string, string | undefined>>({})
  const [priorities, setPriorities] = useState<Record<string, boolean | undefined>>({})
  const [opened, setOpened] = useState<OpenedMail>()
  const [note, setNote] = useState<MailNote>()
  const savingPriority = useRef(Promise.resolve())

  const listed = current.loaded === loaded ? current.mails : loaded
  const isAway = (mail: PersonMail) => (returnDays[mail.id] ?? "") > thaiDay(Date.now())
  const isLow = (mail: PersonMail) => priorities[mail.senderId] ?? mail.lowPriority
  const isPlacedLow = (mail: PersonMail) => (mail.id === opened?.id ? opened.low : isLow(mail))

  const shown = listed.filter((mail) => !gone.includes(mail.id) && !isAway(mail))
  const normal = shown.filter((mail) => !isPlacedLow(mail))
  const low = shown.filter(isPlacedLow)
  const mails = [...normal, ...low]
  const openId = (mails.find(({ id }) => id === opened?.id) ?? mails.at(0))?.id

  const placeOf = (mail: PersonMail): OpenedMail => ({ id: mail.id, low: isPlacedLow(mail) })
  const open = (mail: PersonMail) => setOpened(placeOf(mail))

  const openNextAfter = (mail: PersonMail) => {
    const next = mails.at(mails.findIndex(({ id }) => id === mail.id) + 1) ?? mails.find(({ id }) => id !== mail.id)
    setOpened((now) => (now && now.id !== mail.id ? now : next && placeOf(next)))
  }

  const leave = (mail: PersonMail) => {
    setGone((ids) => [...ids, mail.id])
    openNextAfter(mail)
  }
  const comeBack = (mail: PersonMail) => setGone((ids) => ids.filter((id) => id !== mail.id))
  const setReturnDay = (mail: PersonMail, returnDay?: string) =>
    setReturnDays((days) => ({ ...days, [mail.id]: returnDay }))

  const fail = (text: string, action: string, cause: unknown) => {
    setNote({ text })
    console.error(new Error(`${action} failed`, { cause }))
  }

  const send = async (mail: PersonMail, body: string) => {
    setNote(undefined)
    try {
      await source.sendReply(mail.id, body)
      leave(mail)
    } catch (cause) {
      fail(COPY.sendFailed(mail.from), `sending the reply to mail ${mail.id}`, cause)
    }
  }

  const snooze = async (mail: PersonMail, returnDay: string) => {
    setNote(undefined)
    setReturnDay(mail, returnDay)
    openNextAfter(mail)
    try {
      await source.snooze(mail.id, returnDay)
    } catch (cause) {
      setReturnDay(mail)
      fail(COPY.snoozeFailed(mail.from), `putting mail ${mail.id} off to ${returnDay}`, cause)
    }
  }

  const add = async (mailIds: Array<string>) => {
    try {
      const fresh = await source.peopleMails()
      const added = fresh.filter(({ id }) => mailIds.includes(id) && !listed.some((mail) => mail.id === id))
      setCurrent({ loaded, mails: [...listed, ...added] })
    } catch (cause) {
      console.error(new Error(`showing ${mailIds.length} mails of a new person failed`, { cause }))
    }
  }

  const restore = async (mail: PersonMail) => {
    setNote(undefined)
    try {
      await source.restoreMail(mail.id)
      comeBack(mail)
      open(mail)
    } catch (cause) {
      fail(COPY.restoreFailed(mail.from), `bringing mail ${mail.id} back from the trash`, cause)
    }
  }

  const trash = async (mail: PersonMail) => {
    setNote(undefined)
    leave(mail)
    try {
      await source.trashMail(mail.id)
      setNote({ text: COPY.trashed(mail.from), undo: () => void restore(mail) })
    } catch (cause) {
      comeBack(mail)
      fail(COPY.trashFailed(mail.from), `moving mail ${mail.id} to the trash`, cause)
    }
  }

  const togglePriority = (mail: PersonMail) => {
    const next = !isLow(mail)
    open(mail)
    setPriorities((all) => ({ ...all, [mail.senderId]: next }))
    savingPriority.current = savingPriority.current
      .then(() => source.setLowPriority(mail.senderId, next))
      .catch((cause: unknown) => {
        setPriorities((all) => (all[mail.senderId] === next ? { ...all, [mail.senderId]: !next } : all))
        fail(COPY.priorityFailed(mail.from), `saving the priority of the sender of mail ${mail.id}`, cause)
      })
  }

  return {
    normal,
    low,
    openId,
    chosenId: opened?.id,
    note,
    isLow,
    open,
    send,
    snooze,
    trash,
    togglePriority,
    add,
    closeNote: () => setNote(undefined),
  }
}
