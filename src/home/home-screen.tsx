import { useState } from "react"
import { Button } from "@/components/ui/button"
import { COPY } from "@/home/copy"
import { AutoHandledCard, ArchiveEntryCard } from "@/home/empty-day"
import { FinanceCard } from "@/home/finance-card"
import { HomeHeader, SectionHeading } from "@/home/header"
import { NewSenders } from "@/home/new-senders"
import { PersonCard } from "@/home/person-card"
import type { ReplyComposer } from "@/mail/compose"
import type { HomeData } from "@/mail/index"
import type { MailSource, NewSender, PersonMail, SenderRule, SenderRuleChoice } from "@/mail/source"
import { applyOutcomes } from "@/unsubscribe/model"
import type { UnsubscribeRequest } from "@/unsubscribe/model"
import { UnsubscribeNote } from "@/unsubscribe/unsubscribe-note"
import type { UnsubscribeNoteData } from "@/unsubscribe/unsubscribe-note"

interface HomeScreenProps {
  data: HomeData
  day: string
  source: MailSource
  composer: ReplyComposer
}

function initialChoices(senders: Array<NewSender>) {
  return Object.fromEntries(senders.map((s) => [s.id, s.suggested])) as Record<string, SenderRule | undefined>
}

function chosenRules(choices: Record<string, SenderRule | undefined>): Array<SenderRuleChoice> {
  return Object.entries(choices).flatMap(([senderId, rule]) => (rule ? [{ senderId, rule }] : []))
}

export function HomeScreen({ data, day, source, composer }: HomeScreenProps) {
  const [people, setPeople] = useState(data.people)
  const [senders, setSenders] = useState(data.newSenders)
  const [choices, setChoices] = useState(() => initialChoices(data.newSenders))
  const [note, setNote] = useState<UnsubscribeNoteData>()

  const dropPerson = (mail: PersonMail) => setPeople((list) => list.filter((p) => p.id !== mail.id))

  const send = async (mail: PersonMail, body: string) => {
    try {
      await source.sendReply(mail.id, body)
      dropPerson(mail)
    } catch (cause) {
      console.error(new Error(`sending reply to mail ${mail.id} failed`, { cause }))
    }
  }

  const applyRules = async () => {
    const rules = chosenRules(choices)
    try {
      await source.saveSenderRules(rules)
      setSenders(await source.newSenders())
    } catch (cause) {
      console.error(new Error(`saving ${rules.length} sender rules failed`, { cause }))
    }
  }

  const choose = (senderId: string, rule: SenderRule | undefined) =>
    setChoices((current) => ({ ...current, [senderId]: rule }))

  const unsubscribe = async (sender: NewSender, request: UnsubscribeRequest) => {
    const result = await source.unsubscribe(request)
    setSenders((list) =>
      list.map((s) => (s.id === sender.id ? { ...s, unsubscribe: applyOutcomes(s.unsubscribe, result.outcomes) } : s))
    )
    if (result.dropAfter) choose(sender.id, "drop")
    setNote({ senderName: sender.name, result })
  }

  const title = people.length > 0 ? COPY.peopleTitle(people.length) : COPY.noPeopleTitle
  const remembered = data.autoHandled.deleted + data.autoHandled.kept
  const isEmptyDay = people.length === 0 && senders.length === 0

  return (
    <div className="min-h-dvh overflow-x-clip bg-muted/40">
      <HomeHeader title={title} day={day} accounts={data.accounts} />
      <main className="space-y-3 px-3 pt-3 pb-4">
        {people.map((p) => (
          <PersonCard key={p.id} mail={p} composer={composer} onSend={(m, b) => void send(m, b)} onLater={dropPerson} />
        ))}
        {isEmptyDay && <AutoHandledCard auto={data.autoHandled} />}
        {!isEmptyDay && <SectionHeading title={COPY.financeTitle} note={COPY.financeNote} />}
        <FinanceCard finance={data.finance} />
        {senders.length > 0 && (
          <>
            <SectionHeading title={COPY.newSendersTitle(senders.length)} note={COPY.rememberedNote(remembered)} />
            <NewSenders senders={senders} choices={choices} onChoose={choose} onUnsubscribe={unsubscribe} />
          </>
        )}
        {isEmptyDay && <ArchiveEntryCard backlog={data.archiveBacklog} />}
      </main>
      {senders.length > 0 && (
        <footer className="sticky bottom-(--tab-bar-space) border-t bg-background px-4 pt-3 pb-4">
          <Button className="h-12 w-full text-base" onClick={() => void applyRules()}>
            {COPY.apply}
          </Button>
        </footer>
      )}
      {note && <UnsubscribeNote note={note} onClose={() => setNote(undefined)} />}
    </div>
  )
}
