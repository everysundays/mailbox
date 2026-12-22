import { useState } from "react"
import { COPY } from "@/home/copy"
import { AutoHandledCard } from "@/home/empty-day"
import { HomeHeader, SectionHeading } from "@/home/header"
import { NewSenders } from "@/home/new-senders"
import { PersonCard } from "@/home/person-card"
import { SnoozeSheet } from "@/home/snooze-sheet"
import { useNewSenders } from "@/home/use-new-senders"
import type { ReplyComposer } from "@/mail/compose"
import { accountToneFor } from "@/mail/account-tone"
import { thaiDay } from "@/mail/day"
import type { HomeData } from "@/mail/index"
import type { MailSource, PersonMail } from "@/mail/source"
import { UnsubscribeNote } from "@/unsubscribe/unsubscribe-note"

interface HomeScreenProps {
  data: HomeData
  day: string
  source: MailSource
  composer: ReplyComposer
}

interface Snoozing {
  mail: PersonMail
  open: boolean
}

export function HomeScreen({ data, day, source, composer }: HomeScreenProps) {
  const [current, setCurrent] = useState({ loaded: data.people, people: data.people })
  const [answered, setAnswered] = useState<Array<string>>([])
  const [returnDays, setReturnDays] = useState<Record<string, string | undefined>>({})
  const [snoozing, setSnoozing] = useState<Snoozing>()

  const isAway = (mail: PersonMail) => (returnDays[mail.id] ?? "") > thaiDay(Date.now())
  const listed = current.loaded === data.people ? current.people : data.people
  const people = listed.filter((p) => !answered.includes(p.id) && !isAway(p))
  const setReturnDay = (mail: PersonMail, returnDay?: string) =>
    setReturnDays((days) => ({ ...days, [mail.id]: returnDay }))
  const closeCalendar = () => setSnoozing((current) => current && { ...current, open: false })

  const send = async (mail: PersonMail, body: string) => {
    try {
      await source.sendReply(mail.id, body)
      setAnswered((ids) => [...ids, mail.id])
    } catch (cause) {
      console.error(new Error(`sending reply to mail ${mail.id} failed`, { cause }))
    }
  }

  const snooze = async (mail: PersonMail, returnDay: string) => {
    closeCalendar()
    setReturnDay(mail, returnDay)
    try {
      await source.snooze(mail.id, returnDay)
    } catch (cause) {
      setReturnDay(mail)
      console.error(new Error(`putting mail ${mail.id} off to ${returnDay} failed`, { cause }))
    }
  }

  const showPeople = async (mailIds: Array<string>) => {
    try {
      const fresh = await source.peopleMails()
      const added = fresh.filter(({ id }) => mailIds.includes(id) && !listed.some((p) => p.id === id))
      setCurrent({ loaded: data.people, people: [...listed, ...added] })
    } catch (cause) {
      console.error(new Error(`showing ${mailIds.length} mails of a new person failed`, { cause }))
    }
  }

  const { senders, open, running, note, toggle, choose, closeNote } = useNewSenders(data.newSenders, source, showPeople)

  const title = people.length > 0 ? COPY.peopleTitle(people.length) : COPY.noPeopleTitle
  const remembered = data.autoHandled.deleted + data.autoHandled.kept
  const isEmptyDay = people.length === 0 && senders.length === 0

  return (
    <div className="min-h-dvh overflow-x-clip bg-muted/40">
      <HomeHeader title={title} day={day} accounts={data.accounts} />
      <main className="space-y-3 px-3 pt-3 pb-4">
        {people.map((p) => (
          <PersonCard
            key={p.id}
            mail={p}
            tone={accountToneFor(data.accounts, p.account)}
            composer={composer}
            onSend={(m, b) => void send(m, b)}
            onLater={(m) => setSnoozing({ mail: m, open: true })}
          />
        ))}
        {isEmptyDay && <AutoHandledCard auto={data.autoHandled} />}
        {senders.length > 0 && (
          <>
            <SectionHeading title={COPY.newSendersTitle(senders.length)} note={COPY.rememberedNote(remembered)} />
            <NewSenders
              senders={senders}
              open={open}
              running={running}
              onToggle={(id) => void toggle(id)}
              onChoose={(sender, choice) => void choose(sender, choice)}
            />
          </>
        )}
      </main>
      {snoozing && (
        <SnoozeSheet
          open={snoozing.open}
          senderName={snoozing.mail.from}
          onPick={(returnDay) => void snooze(snoozing.mail, returnDay)}
          onClose={closeCalendar}
        />
      )}
      {note && <UnsubscribeNote note={note} onClose={closeNote} />}
    </div>
  )
}
