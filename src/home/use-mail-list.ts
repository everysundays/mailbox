import { useEffect, useRef, useState } from "react"
import { COPY } from "@/home/copy"
import type { PriorityMove } from "@/home/mail-actions"
import { thaiDay } from "@/mail/day"
import type { MailSource, PersonMail } from "@/mail/source"

interface PlacedMail {
  id: string
  low: boolean
}

interface Failure {
  mailId: string
  key: string
  text: string
}

const REMOVE_WAYS = {
  trash: {
    move: (source: MailSource, mailId: string) => source.trashMail(mailId),
    action: "trashing",
    done: COPY.trashed,
    failed: COPY.trashFailed,
  },
  archive: {
    move: (source: MailSource, mailId: string) => source.archiveMail(mailId),
    action: "archiving",
    done: COPY.archived,
    failed: COPY.archiveFailed,
  },
}

export type RemoveWay = keyof typeof REMOVE_WAYS

interface RemovedMail {
  order: number
  mail: PersonMail
  way: RemoveWay
}

export interface MailNote {
  id: string
  text: string
  detail?: string
  close: () => void
  undo?: () => void
}

function useMailNotes() {
  const [failures, setFailures] = useState<Array<Failure>>([])
  const [removed, setRemoved] = useState<Array<RemovedMail>>([])

  const forgetFailure = (key: string) => setFailures((all) => all.filter((failure) => failure.key !== key))
  const tell = (mail: PersonMail, key: string, text: string) =>
    setFailures((all) => [...all.filter((failure) => failure.key !== key), { mailId: mail.id, key, text }])

  return {
    failure: failures.at(0),
    lastRemoved: removed.at(-1),
    forgetFailure,
    forgetFailuresOf: (mail: PersonMail) => setFailures((all) => all.filter(({ mailId }) => mailId !== mail.id)),
    tell,
    fail: (mail: PersonMail, key: string, text: string, cause: unknown) => {
      tell(mail, key, text)
      console.error(new Error(`${key} failed`, { cause }))
    },
    addRemoved: (added: RemovedMail) => setRemoved((all) => [...all, added].sort((a, b) => a.order - b.order)),
    dropRemoved: ({ order }: RemovedMail) => setRemoved((all) => all.filter((one) => one.order !== order)),
    forgetRemoved: () => setRemoved([]),
  }
}

function useSenderPriorities(source: MailSource, onFailure: (mail: PersonMail, cause: unknown) => void) {
  const [priorities, setPriorities] = useState<Record<string, boolean | undefined>>({})
  const saving = useRef(Promise.resolve())
  const saved = useRef<Record<string, boolean | undefined>>({})
  const lastPress = useRef<Record<string, symbol>>({})

  const isLow = (mail: PersonMail) => priorities[mail.senderId] ?? mail.lowPriority

  const toggle = (mail: PersonMail) => {
    const { senderId } = mail
    const next = !isLow(mail)
    const press = Symbol(senderId)
    lastPress.current[senderId] = press
    setPriorities((all) => ({ ...all, [senderId]: next }))
    const save = async () => {
      try {
        await source.setLowPriority(senderId, next)
        saved.current[senderId] = next
      } catch (cause) {
        if (lastPress.current[senderId] !== press) return
        setPriorities((all) => ({ ...all, [senderId]: saved.current[senderId] }))
        onFailure(mail, cause)
      }
    }
    saving.current = saving.current.then(save)
  }

  const markRaised = (senderId: string) => {
    saved.current[senderId] = false
    setPriorities((all) => ({ ...all, [senderId]: false }))
  }

  return { isLow, toggle, markRaised }
}

export function useMailList(loaded: Array<PersonMail>, source: MailSource) {
  const [current, setCurrent] = useState({ loaded, mails: loaded })
  const [gone, setGone] = useState<Array<string>>([])
  const [releasing, setReleasing] = useState<Array<string>>([])
  const [returnDays, setReturnDays] = useState<Record<string, string | undefined>>({})
  const [opened, setOpened] = useState<PlacedMail>()
  const notes = useMailNotes()
  const priorities = useSenderPriorities(source, (mail, cause) =>
    notes.fail(mail, `saving the priority of the sender of mail ${mail.id}`, COPY.priorityFailed(mail.from), cause)
  )
  const removeOrder = useRef(0)
  const released = useRef(new Set<string>())

  const listed = current.loaded === loaded ? current.mails : loaded
  const isAway = (mail: PersonMail) =>
    gone.includes(mail.id) || releasing.includes(mail.senderId) || (returnDays[mail.id] ?? "") > thaiDay(Date.now())
  const isPlacedLow = (mail: PersonMail) => (mail.id === opened?.id ? opened.low : priorities.isLow(mail))

  const shown = listed.filter((mail) => !isAway(mail))
  const normal = shown.filter((mail) => !isPlacedLow(mail))
  const low = shown.filter(isPlacedLow)
  const placed: Array<PlacedMail> = [
    ...normal.map(({ id }) => ({ id, low: false })),
    ...low.map(({ id }) => ({ id, low: true })),
  ]
  const openId = (placed.find(({ id }) => id === opened?.id) ?? placed.at(0))?.id

  const onScreen = useRef(placed)
  useEffect(() => {
    onScreen.current = placed
  })

  const open = (mail: PersonMail) => setOpened({ id: mail.id, low: isPlacedLow(mail) })

  const openNextAfter = (mail: PersonMail, leaving = [mail.id]) => {
    const mails = onScreen.current
    const stays = ({ id }: PlacedMail) => !leaving.includes(id)
    const next = mails.slice(mails.findIndex(({ id }) => id === mail.id) + 1).find(stays) ?? mails.find(stays)
    setOpened((now) => (now && stays(now) ? now : next))
  }

  const leave = (mail: PersonMail) => {
    notes.forgetFailuresOf(mail)
    openNextAfter(mail)
    setGone((ids) => [...ids, mail.id])
  }
  const comeBack = (mail: PersonMail) => setGone((ids) => ids.filter((id) => id !== mail.id))
  const setReturnDay = (mail: PersonMail, returnDay?: string) =>
    setReturnDays((days) => ({ ...days, [mail.id]: returnDay }))

  const send = async (mail: PersonMail, body: string) => {
    const action = `sending the reply to mail ${mail.id}`
    notes.forgetFailure(action)
    try {
      const sent = await source.sendReply(mail.id, body)
      leave(mail)
      if (sent === "other-text-sent-before") notes.tell(mail, action, COPY.otherTextSentBefore(mail.from))
    } catch (cause) {
      notes.fail(mail, action, COPY.sendFailed(mail.from), cause)
    }
  }

  const snooze = async (mail: PersonMail, returnDay: string) => {
    const action = `putting mail ${mail.id} off`
    notes.forgetFailuresOf(mail)
    openNextAfter(mail)
    setReturnDay(mail, returnDay)
    try {
      await source.snooze(mail.id, returnDay)
    } catch (cause) {
      setReturnDay(mail)
      notes.fail(mail, action, COPY.snoozeFailed(mail.from), cause)
    }
  }

  const changeListed = (change: (mails: Array<PersonMail>) => Array<PersonMail>) =>
    setCurrent((now) => ({ loaded, mails: change(now.loaded === loaded ? now.mails : loaded) }))

  const addRaised = async (senderId: string) => {
    priorities.markRaised(senderId)
    released.current.delete(senderId)
    try {
      const fresh = await source.peopleMails()
      const wanted = fresh.filter((mail) => mail.senderId === senderId)
      changeListed((mails) => [
        ...mails.map((mail) => wanted.find(({ id }) => id === mail.id) ?? mail),
        ...wanted.filter(({ id }) => !mails.some((mail) => mail.id === id)),
      ])
    } catch (cause) {
      console.error(new Error(`showing the mail of a raised sender failed`, { cause }))
    }
  }

  const restore = async (removed: RemovedMail) => {
    const { mail } = removed
    const action = `bringing mail ${mail.id} back to the Inbox`
    notes.forgetFailure(action)
    notes.dropRemoved(removed)
    try {
      await source.restoreMail(mail.id)
      if (released.current.has(mail.senderId)) return
      changeListed((mails) => (mails.some(({ id }) => id === mail.id) ? mails : [mail, ...mails]))
      comeBack(mail)
      open(mail)
    } catch (cause) {
      notes.addRemoved(removed)
      notes.fail(mail, action, COPY.restoreFailed(mail.from), cause)
    }
  }

  const remove = async (mail: PersonMail, way: RemoveWay) => {
    const { move, action, failed } = REMOVE_WAYS[way]
    const order = ++removeOrder.current
    leave(mail)
    try {
      await move(source, mail.id)
      notes.addRemoved({ order, mail, way })
    } catch (cause) {
      comeBack(mail)
      notes.fail(mail, `${action} mail ${mail.id}`, failed(mail.from), cause)
    }
  }

  const priorityMoveOf = (mail: PersonMail): PriorityMove => {
    if (priorities.isLow(mail)) return "raise"
    return mail.raised ? "release" : "lower"
  }

  const stillListed = async ({ senderId }: PersonMail) => {
    try {
      return (await source.peopleMails()).filter((mail) => mail.senderId === senderId)
    } catch (cause) {
      console.error(new Error("reading the mail left by a released sender failed", { cause }))
      return []
    }
  }

  const release = async (mail: PersonMail) => {
    const { senderId } = mail
    const ofSender = listed.filter((one) => one.senderId === senderId)
    notes.forgetRemoved()
    ofSender.forEach(notes.forgetFailuresOf)
    openNextAfter(mail, ofSender.map(({ id }) => id))
    setReleasing((ids) => [...ids, senderId])
    try {
      await source.releaseSender(senderId)
      released.current.add(senderId)
      const left = await stillListed(mail)
      changeListed((mails) =>
        mails.flatMap((one) => (one.senderId === senderId ? left.filter(({ id }) => id === one.id) : [one]))
      )
      return true
    } catch (cause) {
      notes.fail(mail, `releasing the priority of the sender of mail ${mail.id}`, COPY.priorityFailed(mail.from), cause)
      return false
    } finally {
      setReleasing((ids) => ids.filter((id) => id !== senderId))
    }
  }

  const movePriority = async (mail: PersonMail) => {
    if (priorityMoveOf(mail) === "release") return release(mail)
    open(mail)
    priorities.toggle(mail)
    return false
  }

  const { failure, lastRemoved } = notes
  const failedNote: MailNote | undefined = failure && {
    id: failure.key,
    text: failure.text,
    close: () => notes.forgetFailure(failure.key),
  }
  const removedNote: MailNote | undefined = lastRemoved && {
    id: `removed ${lastRemoved.order}`,
    text: REMOVE_WAYS[lastRemoved.way].done(lastRemoved.mail.from),
    close: notes.forgetRemoved,
    undo: () => void restore(lastRemoved),
  }

  return {
    normal,
    low,
    away: listed.filter(isAway),
    openId,
    chosenId: opened?.id,
    failedNote,
    removedNote,
    priorityMoveOf,
    open,
    send,
    snooze,
    remove,
    movePriority,
    addRaised,
    hide: (mailIds: Array<string>) => setGone((ids) => [...ids, ...mailIds]),
    unhide: (mailIds: Array<string>) => setGone((ids) => ids.filter((id) => !mailIds.includes(id))),
    forgetRemoved: notes.forgetRemoved,
  }
}
