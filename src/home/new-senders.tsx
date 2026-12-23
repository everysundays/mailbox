import { useState } from "react"
import { ArrowUp, ChevronDown, ChevronUp, ExternalLink, MailX } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"
import { COPY } from "@/home/copy"
import { formatCount, formatMailDate } from "@/home/format"
import { Action } from "@/home/mail-actions"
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

interface ChoicesProps {
  running?: SenderChoice
  onChoose: (choice: SenderChoice) => void
}

function SenderActions({ gmailUrl, running, onChoose }: ChoicesProps & { gmailUrl: string }) {
  const busy = running !== undefined
  return (
    <div className="-mx-4 -mb-px grid grid-cols-3 border-y" data-testid="sender-actions">
      <Action disabled={busy} onClick={() => onChoose("drop")}>
        <MailX />
        {running === "drop" ? COPY.unsubbing : COPY.unsub}
      </Action>
      <Action asChild>
        <GmailAnchor href={gmailUrl}>
          <ExternalLink />
          {COPY.goSee}
        </GmailAnchor>
      </Action>
      <Action disabled={busy} onClick={() => onChoose("person")}>
        <ArrowUp />
        {COPY.raisePriority}
      </Action>
    </div>
  )
}

interface MailRowProps {
  mail: SenderMail
  open: boolean
  onToggle: () => void
}

function MailRow({ mail, open, onToggle }: MailRowProps) {
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className="block w-full space-y-1 py-3 text-left">
      <span className="flex justify-between gap-2">
        <span className={cn("min-w-0 text-base", open ? "font-medium wrap-anywhere" : "truncate")}>{mail.subject}</span>
        <span className="shrink-0 text-sm text-muted-foreground">{formatMailDate(new Date(mail.date))}</span>
      </span>
      {open && mail.summary && (
        <span className="block text-base leading-relaxed wrap-anywhere text-muted-foreground">{mail.summary}</span>
      )}
    </button>
  )
}

function SenderMails({ mails, ...choices }: ChoicesProps & { mails: Array<SenderMail> }) {
  const [all, setAll] = useState(false)
  const [openId, setOpenId] = useState(mails.at(0)?.id)
  const shown = all ? mails : mails.slice(0, FIRST_MAILS)
  const hidden = mails.length - shown.length
  return (
    <div>
      {shown.map((mail, i) => (
        <div key={mail.id} data-testid="sender-mail">
          {i > 0 && <Separator />}
          <MailRow
            mail={mail}
            open={mail.id === openId}
            onToggle={() => setOpenId(mail.id === openId ? undefined : mail.id)}
          />
          {mail.id === openId && <SenderActions gmailUrl={mail.gmailUrl} {...choices} />}
        </div>
      ))}
      {hidden > 0 && (
        <Button variant="ghost" className="my-1 h-11 w-full" onClick={() => setAll(true)}>
          {COPY.moreMails(formatCount(hidden))}
        </Button>
      )}
    </div>
  )
}

function OpenedSender({ open, ...choices }: ChoicesProps & { open: OpenSender }) {
  if (open.failed) return <p className="py-3 text-muted-foreground">{COPY.mailsNotOpened}</p>
  if (!open.mails) return <p className="py-3 text-muted-foreground">{COPY.openingMails}</p>
  return <SenderMails mails={open.mails} {...choices} />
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
