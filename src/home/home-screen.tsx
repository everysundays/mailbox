import { useState } from "react"
import { COPY } from "@/home/copy"
import { AutoHandledCard } from "@/home/empty-day"
import { HomeHeader, SectionHeading } from "@/home/header"
import { NewSenders } from "@/home/new-senders"
import { PersonCard } from "@/home/person-card"
import { useNewSenders } from "@/home/use-new-senders"
import type { ReplyComposer } from "@/mail/compose"
import { accountToneFor } from "@/mail/account-tone"
import type { HomeData } from "@/mail/index"
import type { MailSource, PersonMail } from "@/mail/source"
import { UnsubscribeNote } from "@/unsubscribe/unsubscribe-note"

interface HomeScreenProps {
  data: HomeData
  day: string
  source: MailSource
  composer: ReplyComposer
}

export function HomeScreen({ data, day, source, composer }: HomeScreenProps) {
  const [people, setPeople] = useState(data.people)
  const dropPerson = (mail: PersonMail) => setPeople((list) => list.filter((p) => p.id !== mail.id))

  const send = async (mail: PersonMail, body: string) => {
    try {
      await source.sendReply(mail.id, body)
      dropPerson(mail)
    } catch (cause) {
      console.error(new Error(`sending reply to mail ${mail.id} failed`, { cause }))
    }
  }

  const showPeople = async (mailIds: Array<string>) => {
    try {
      const fresh = await source.peopleMails()
      setPeople((list) => fresh.filter(({ id }) => mailIds.includes(id) || list.some((p) => p.id === id)))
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
            onLater={dropPerson}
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
      {note && <UnsubscribeNote note={note} onClose={closeNote} />}
    </div>
  )
}
