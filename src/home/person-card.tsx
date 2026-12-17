import { useState } from "react"
import { ExternalLink } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { COPY } from "@/home/copy"
import type { ReplyComposer } from "@/mail/compose"
import { shortenAsk } from "@/mail/text"
import type { PersonMail } from "@/mail/source"

interface PersonCardProps {
  mail: PersonMail
  composer: ReplyComposer
  onSend: (mail: PersonMail, body: string) => void
  onLater: (mail: PersonMail) => void
}

export function PersonCard({ mail, composer, onSend, onLater }: PersonCardProps) {
  const [draft, setDraft] = useState(mail.draft)

  const compose = async (gist: string) => {
    try {
      setDraft(await composer.composeReply(mail, gist))
    } catch (cause) {
      console.error(new Error(`composeReply failed for mail ${mail.id}`, { cause }))
    }
  }

  return (
    <Card className="gap-3 py-4" data-testid="person-card">
      <CardContent className="min-w-0 space-y-2 px-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 font-semibold break-all">
            {mail.from}{" "}
            <span className="font-normal text-muted-foreground">
              · {mail.relation} · {mail.account}
            </span>
          </span>
          {mail.due && <span className="shrink-0 text-xs font-medium">{mail.due}</span>}
        </div>
        <p className="truncate" data-testid="ask">
          {shortenAsk(mail.ask)}
        </p>
        <Textarea
          rows={2}
          placeholder={COPY.gistPlaceholder}
          className="min-h-0 text-sm"
          onChange={(e) => void compose(e.target.value)}
        />
        <p className="rounded-md bg-muted px-3 py-2 text-sm" aria-label={COPY.draftLabel} data-testid="draft">
          {draft}
        </p>
        <div className="flex gap-2">
          <Button className="h-11 flex-1" onClick={() => onSend(mail, draft)}>
            {COPY.send}
          </Button>
          <Button variant="outline" className="h-11" onClick={() => onLater(mail)}>
            {COPY.later}
          </Button>
          <Button variant="ghost" size="icon" className="size-11" aria-label={COPY.openInGmail} asChild>
            <a href={mail.gmailUrl} target="_blank" rel="noreferrer">
              <ExternalLink />
            </a>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
