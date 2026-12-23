import { useState } from "react"
import { cn } from "@/lib/utils"
import { MailActions } from "@/home/mail-actions"
import type { PriorityMove } from "@/home/mail-actions"
import { ReplyBox } from "@/home/reply-box"
import type { RemoveWay } from "@/home/use-mail-list"
import { useReplyDraft } from "@/home/use-reply-draft"
import type { AccountTone } from "@/mail/account-tone"
import type { ReplyComposer } from "@/mail/compose"
import type { PersonMail } from "@/mail/source"

function MailRow({ mail, onOpen }: { mail: PersonMail; onOpen: () => void }) {
  return (
    <button type="button" aria-expanded={false} onClick={onOpen} className="block w-full px-4 py-3 text-left">
      <span className="block truncate text-base font-semibold" data-testid="from">
        {mail.from}
      </span>
      <span className="block truncate text-sm text-muted-foreground">{mail.ask}</span>
    </button>
  )
}

function MailText({ mail, tone }: { mail: PersonMail; tone?: AccountTone }) {
  return (
    <div className="space-y-2 p-4">
      <div>
        <p className="text-xl font-semibold wrap-anywhere" data-testid="from">
          {mail.from}
        </p>
        <p
          className={cn(
            "text-base break-all",
            tone ? ["inline-block rounded-full px-3 py-0.5 text-account-foreground", tone] : "text-muted-foreground"
          )}
          data-testid="account"
        >
          {mail.account}
        </p>
      </div>
      <p className="text-base leading-relaxed wrap-anywhere" data-testid="ask">
        {mail.ask}
      </p>
    </div>
  )
}

export interface MailHandlers {
  onOpen: (mail: PersonMail) => void
  onSend: (mail: PersonMail, body: string) => Promise<void>
  onRemove: (mail: PersonMail, way: RemoveWay) => void
  onPriority: (mail: PersonMail) => void
  onSnooze: (mail: PersonMail) => void
}

interface PersonCardProps extends MailHandlers {
  mail: PersonMail
  open: boolean
  away: boolean
  priorityMove: PriorityMove
  tone?: AccountTone
  composer: ReplyComposer
  className?: string
}

export function PersonCard({ mail, open, away, priorityMove, tone, composer, className, ...on }: PersonCardProps) {
  const [replying, setReplying] = useState(false)
  const [sending, setSending] = useState(false)
  const { gist, draft, type, writeAgain } = useReplyDraft(mail, composer, away)

  const toggleReply = () => {
    on.onOpen(mail)
    setReplying(!replying)
  }
  const discard = () => {
    type("")
    setReplying(false)
  }
  const send = async (body: string) => {
    setSending(true)
    await on.onSend(mail, body)
    setSending(false)
  }

  if (away) return null
  return (
    <div
      className={cn("bg-card", className)}
      data-testid="person-card"
      data-mail={mail.id}
      data-writing={gist ? "" : undefined}
    >
      {open ? (
        <>
          <MailText mail={mail} tone={tone} />
          <MailActions
            gmailUrl={mail.gmailUrl}
            replying={replying}
            priorityMove={priorityMove}
            onTrash={() => on.onRemove(mail, "trash")}
            onArchive={() => on.onRemove(mail, "archive")}
            onReply={toggleReply}
            onPriority={() => on.onPriority(mail)}
            onSnooze={() => on.onSnooze(mail)}
          />
          {replying && (
            <ReplyBox
              gist={gist}
              draft={draft}
              sending={sending}
              onType={type}
              onSend={(body) => void send(body)}
              onWriteAgain={writeAgain}
              onDiscard={discard}
            />
          )}
        </>
      ) : (
        <MailRow mail={mail} onOpen={() => on.onOpen(mail)} />
      )}
    </div>
  )
}
