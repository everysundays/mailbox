import { useState } from "react"
import { ChevronDown, ChevronUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { COPY } from "@/home/copy"
import { formatCount, formatMailDate } from "@/home/format"
import type { OpenSender } from "@/home/use-new-senders"
import { GmailAnchor } from "@/mail/gmail-anchor"
import type { NewSender, SenderChoice, SenderMail } from "@/mail/source"

const FIRST_MAILS = 10

function SenderRow({ sender, open, onToggle }: { sender: NewSender; open: boolean; onToggle: () => void }) {
  const Icon = open ? ChevronUp : ChevronDown
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center gap-2 py-3 text-left">
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-base font-semibold wrap-anywhere">
          {sender.name}{" "}
          <span className="font-normal text-muted-foreground">{COPY.senderCount(formatCount(sender.count))}</span>
        </span>
        <span className="block truncate text-sm text-muted-foreground">{sender.lastSubject}</span>
      </span>
      <Icon className="size-5 shrink-0 text-muted-foreground" />
    </button>
  )
}

function MailRow({ mail }: { mail: SenderMail }) {
  return (
    <div className="space-y-1 py-3" data-testid="sender-mail">
      <div className="flex justify-between gap-2">
        <p className="min-w-0 text-base font-medium wrap-anywhere">{mail.subject}</p>
        <p className="shrink-0 text-sm text-muted-foreground">{formatMailDate(new Date(mail.date))}</p>
      </div>
      {mail.summary && (
        <p className="text-base leading-relaxed wrap-anywhere text-muted-foreground">{mail.summary}</p>
      )}
      <GmailAnchor
        href={mail.gmailUrl}
        className="relative inline-block text-sm underline after:absolute after:-inset-x-3 after:-inset-y-3"
      >
        {COPY.openInGmail}
      </GmailAnchor>
    </div>
  )
}

function SenderMails({ mails }: { mails: Array<SenderMail> }) {
  const [all, setAll] = useState(false)
  const shown = all ? mails : mails.slice(0, FIRST_MAILS)
  const hidden = mails.length - shown.length
  return (
    <div>
      {shown.map((mail, i) => (
        <div key={mail.id}>
          {i > 0 && <Separator />}
          <MailRow mail={mail} />
        </div>
      ))}
      {hidden > 0 && (
        <Button variant="ghost" className="mb-2 h-11 w-full" onClick={() => setAll(true)}>
          {COPY.moreMails(formatCount(hidden))}
        </Button>
      )}
    </div>
  )
}

interface ChoicesProps {
  running?: SenderChoice
  onChoose: (choice: SenderChoice) => void
}

function Choices({ running, onChoose }: ChoicesProps) {
  const choice = (value: SenderChoice, className: string, label: string) => (
    <Button
      variant="outline"
      className={`h-11 ${className}`}
      disabled={running !== undefined}
      onClick={() => onChoose(value)}
    >
      {label}
    </Button>
  )
  return (
    <div className="space-y-2">
      {choice("person", "w-full", COPY.person)}
      <p className="text-sm text-muted-foreground">{COPY.newsletter}</p>
      <div className="flex gap-2">
        {choice("keep", "flex-1", COPY.keep)}
        {choice("drop", "flex-1", running === "drop" ? COPY.dropping : COPY.drop)}
      </div>
    </div>
  )
}

function OpenedSender({ open, running, onChoose }: ChoicesProps & { open: OpenSender }) {
  if (open.failed) return <p className="py-3 text-muted-foreground">{COPY.mailsNotOpened}</p>
  if (!open.mails) return <p className="py-3 text-muted-foreground">{COPY.openingMails}</p>
  return (
    <>
      <SenderMails mails={open.mails} />
      <div className="pb-3">
        <Choices running={running} onChoose={onChoose} />
      </div>
    </>
  )
}

interface NewSendersProps {
  senders: Array<NewSender>
  open?: OpenSender
  running?: SenderChoice
  onToggle: (senderId: string) => void
  onChoose: (sender: NewSender, choice: SenderChoice) => void
}

export function NewSenders({ senders, open, running, onToggle, onChoose }: NewSendersProps) {
  return (
    <Card className="py-1">
      <CardContent className="px-4">
        {senders.map((sender, i) => (
          <div key={sender.id} data-testid="new-sender">
            {i > 0 && <Separator />}
            <SenderRow sender={sender} open={open?.id === sender.id} onToggle={() => onToggle(sender.id)} />
            {open?.id === sender.id && (
              <>
                <Separator />
                <OpenedSender open={open} running={running} onChoose={(choice) => onChoose(sender, choice)} />
              </>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
