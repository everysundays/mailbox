import { ArrowUp, ChevronDown, ChevronUp, ExternalLink, MailX, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { COPY } from "@/home/copy"
import { formatCount, formatMailDate } from "@/home/format"
import { Action } from "@/home/mail-actions"
import type { OpenSender, SenderMove } from "@/home/use-new-senders"
import { GmailAnchor } from "@/mail/gmail-anchor"
import type { NewSender, SenderMail } from "@/mail/source"

const gist = ({ summary, subject }: SenderMail) => summary || subject

function ClosedMails({ mails }: { mails: Array<SenderMail> }) {
  if (mails.length === 1) return <span className="block truncate text-sm text-muted-foreground">{gist(mails[0])}</span>
  return mails.map((mail) => (
    <span key={mail.id} data-testid="closed-mail" className="flex gap-2 pt-1 text-sm text-muted-foreground">
      <span aria-hidden>•</span>
      <span className="truncate">{gist(mail)}</span>
    </span>
  ))
}

function SenderRow({ sender, open, onToggle }: { sender: NewSender; open: boolean; onToggle: () => void }) {
  const Icon = open ? ChevronUp : ChevronDown
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-start gap-2 py-3 text-left">
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-base font-semibold wrap-anywhere">
          {sender.name}{" "}
          <span className="font-normal text-muted-foreground">{COPY.senderCount(formatCount(sender.count))}</span>
        </span>
        {!open && <ClosedMails mails={sender.newest} />}
      </span>
      <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
    </button>
  )
}

function MailBullet({ mail }: { mail: SenderMail }) {
  return (
    <li data-testid="sender-mail">
      <GmailAnchor href={mail.gmailUrl} className="flex min-h-11 items-start gap-2 py-2.5 text-base">
        <span aria-hidden className="text-muted-foreground">
          •
        </span>
        <span className="line-clamp-2 min-w-0 flex-1 wrap-anywhere">{gist(mail)}</span>
        <span className="flex h-6 shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
          {formatMailDate(new Date(mail.date))}
          <ExternalLink className="size-4" />
        </span>
      </GmailAnchor>
    </li>
  )
}

function MoreMails({ hidden, open, onShowAll }: { hidden: number; open: OpenSender; onShowAll: () => void }) {
  if (open.loading) return <p className="pb-3 text-center text-muted-foreground">{COPY.openingMails}</p>
  return (
    <>
      {open.failed && <p className="text-center text-muted-foreground">{COPY.mailsNotOpened}</p>}
      <Button variant="ghost" className="mb-1 h-11 w-full" onClick={onShowAll}>
        {COPY.moreMails(formatCount(hidden))}
      </Button>
    </>
  )
}

function SenderActions({ running, onMove }: { running?: SenderMove | "refill"; onMove: (move: SenderMove) => void }) {
  const busy = running !== undefined
  return (
    <div className="-mx-4 -mb-px grid grid-cols-3 border-y" data-testid="sender-actions">
      <Action disabled={busy} onClick={() => onMove("empty")}>
        <Trash2 />
        {running === "empty" ? COPY.emptying : COPY.emptySender}
      </Action>
      <Action disabled={busy} onClick={() => onMove("drop")}>
        <MailX />
        {running === "drop" ? COPY.unsubbing : COPY.unsub}
      </Action>
      <Action disabled={busy} onClick={() => onMove("person")}>
        <ArrowUp />
        {COPY.raisePriority}
      </Action>
    </div>
  )
}

interface NewSendersProps {
  senders: Array<NewSender>
  open?: OpenSender
  running?: SenderMove | "refill"
  onToggle: (senderId: string) => void
  onShowAll: (senderId: string) => void
  onMove: (sender: NewSender, move: SenderMove) => void
}

function OpenedSender({ sender, open, running, onShowAll, onMove }: Omit<NewSendersProps, "senders" | "open" | "onToggle"> & { sender: NewSender; open: OpenSender }) {
  const mails = open.mails ?? sender.newest
  const hidden = open.mails ? 0 : sender.count - sender.newest.length
  return (
    <div>
      <ul className="pb-1">
        {mails.map((mail) => (
          <MailBullet key={mail.id} mail={mail} />
        ))}
      </ul>
      {hidden > 0 && <MoreMails hidden={hidden} open={open} onShowAll={() => onShowAll(sender.id)} />}
      <SenderActions running={running} onMove={(move) => onMove(sender, move)} />
    </div>
  )
}

export function NewSenders({ senders, open, onToggle, ...moves }: NewSendersProps) {
  return (
    <Card className="py-1">
      <CardContent className="px-4">
        {senders.map((sender, i) => (
          <div key={sender.id} data-testid="new-sender">
            {i > 0 && <Separator />}
            <SenderRow sender={sender} open={open?.id === sender.id} onToggle={() => onToggle(sender.id)} />
            {open?.id === sender.id && <OpenedSender sender={sender} open={open} {...moves} />}
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
