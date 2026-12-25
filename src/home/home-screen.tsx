import { useState } from "react"
import { COPY } from "@/home/copy"
import { AutoHandledCard } from "@/home/empty-day"
import { HomeHeader, SectionHeading } from "@/home/header"
import { NewSenders } from "@/home/new-senders"
import { MailList } from "@/home/mail-list"
import { MailNotes } from "@/home/mail-note"
import { SnoozeSheet } from "@/home/snooze-sheet"
import { useMailList } from "@/home/use-mail-list"
import { useNewSenders } from "@/home/use-new-senders"
import { useOneTap } from "@/home/use-one-tap"
import type { ReplyComposer } from "@/mail/compose"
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
  const dropSecondTap = useOneTap()
  const list = useMailList(data.people, source)
  const [snoozing, setSnoozing] = useState<Snoozing>()
  const closeCalendar = () => setSnoozing((current) => current && { ...current, open: false })
  const snooze = (mail: PersonMail, returnDay: string) => {
    closeCalendar()
    void list.snooze(mail, returnDay)
  }

  const newSenders = useNewSenders(data.newSenders, source, list)
  const { senders, note, emptiedNote } = newSenders

  const movePriority = async (mail: PersonMail) => {
    if (await list.movePriority(mail)) await newSenders.bringBack(mail.senderId)
  }

  const title = list.normal.length > 0 ? COPY.mailsTitle(list.normal.length) : COPY.mailTitle
  const removedNote = list.removedNote ?? emptiedNote
  const remembered = data.autoHandled.deleted + data.autoHandled.kept
  const isEmptyDay = list.openId === undefined && senders.length === 0

  return (
    <div className="min-h-dvh overflow-x-clip bg-muted/40" onClickCapture={dropSecondTap}>
      <HomeHeader title={title} day={day} accounts={data.accounts} />
      <main className="space-y-3 px-3 pt-3 pb-4">
        <MailList
          accounts={data.accounts}
          normal={list.normal}
          low={list.low}
          away={list.away}
          openId={list.openId}
          chosenId={list.chosenId}
          priorityMoveOf={list.priorityMoveOf}
          composer={composer}
          onOpen={list.open}
          onSend={list.send}
          onRemove={(mail, way) => void list.remove(mail, way)}
          onPriority={(mail) => void movePriority(mail)}
          onSnooze={(mail) => setSnoozing({ mail, open: true })}
        />
        {isEmptyDay && <AutoHandledCard auto={data.autoHandled} />}
        {senders.length > 0 && (
          <>
            <SectionHeading title={COPY.newSendersTitle(senders.length)} note={COPY.rememberedNote(remembered)} />
            <NewSenders
              senders={senders}
              open={newSenders.open}
              running={newSenders.running}
              onToggle={newSenders.toggle}
              onShowAll={(id) => void newSenders.showAll(id)}
              onMove={(sender, move) => {
                list.forgetRemoved()
                void newSenders.move(sender, move)
              }}
            />
          </>
        )}
      </main>
      {snoozing && (
        <SnoozeSheet
          open={snoozing.open}
          senderName={snoozing.mail.from}
          onPick={(returnDay) => snooze(snoozing.mail, returnDay)}
          onClose={closeCalendar}
        />
      )}
      {list.failedNote || removedNote ? (
        <MailNotes failed={list.failedNote} removed={removedNote} />
      ) : (
        note && <UnsubscribeNote note={note} onClose={newSenders.closeNote} />
      )}
    </div>
  )
}
