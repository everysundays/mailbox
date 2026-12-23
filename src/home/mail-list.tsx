import { useEffect, useRef } from "react"
import { cn } from "@/lib/utils"
import { COPY } from "@/home/copy"
import { SectionHeading } from "@/home/header"
import type { PriorityMove } from "@/home/mail-actions"
import { PersonCard } from "@/home/person-card"
import type { MailHandlers } from "@/home/person-card"
import { accountToneFor } from "@/mail/account-tone"
import type { ReplyComposer } from "@/mail/compose"
import type { Account, PersonMail } from "@/mail/source"

const OPEN_CARD = "my-3 scroll-mt-3 scroll-mb-[calc(var(--tab-bar-space)+0.75rem)] rounded-xl ring-2 ring-primary first:mt-0"

function rowShape(mails: Array<PersonMail>, index: number, openId?: string) {
  const isRow = (mail?: PersonMail) => mail !== undefined && mail.id !== openId
  return cn(
    "border-x border-b",
    (index === 0 || !isRow(mails[index - 1])) && "rounded-t-xl border-t",
    !isRow(mails[index + 1]) && "rounded-b-xl"
  )
}

interface MailListProps extends MailHandlers {
  accounts: Array<Account>
  normal: Array<PersonMail>
  low: Array<PersonMail>
  away: Array<PersonMail>
  openId?: string
  chosenId?: string
  priorityMoveOf: (mail: PersonMail) => PriorityMove
  composer: ReplyComposer
}

export function MailList({ accounts, normal, low, away, openId, chosenId, priorityMoveOf, composer, ...on }: MailListProps) {
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!chosenId) return
    const card = [...(list.current?.children ?? [])].find((child) => child.getAttribute("data-mail") === chosenId)
    if (card && "scrollIntoView" in card) card.scrollIntoView({ block: "nearest" })
  }, [chosenId])

  const cards = (mails: Array<PersonMail>, areAway = false) =>
    mails.map((mail, index) => (
      <PersonCard
        key={mail.id}
        mail={mail}
        open={mail.id === openId}
        away={areAway}
        priorityMove={priorityMoveOf(mail)}
        tone={accountToneFor(accounts, mail.account)}
        composer={composer}
        className={mail.id === openId ? OPEN_CARD : rowShape(mails, index, openId)}
        {...on}
      />
    ))

  return (
    <div ref={list}>
      {[
        ...cards(normal),
        ...(low.length > 0 ? [<SectionHeading key="low" title={COPY.lowPriorityTitle(low.length)} />] : []),
        ...cards(low),
        ...cards(away, true),
      ]}
    </div>
  )
}
