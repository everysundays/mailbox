import { useState } from "react"
import { ExternalLink } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { COPY } from "@/home/copy"
import type { ReplyComposer } from "@/mail/compose"
import type { PersonMail } from "@/mail/source"

interface PersonCardProps {
  mail: PersonMail
  composer: ReplyComposer
  onSend: (mail: PersonMail, body: string) => void
  onLater: (mail: PersonMail) => void
}

export function PersonCard({ mail, composer, onSend, onLater }: PersonCardProps) {
  const [draft, setDraft] = useState(mail.draft)
  const [replying, setReplying] = useState(false)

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
        <div>
          <p className="text-xl font-semibold">{mail.from}</p>
          <p className="text-base break-all text-muted-foreground">{mail.account}</p>
        </div>
        <p className="text-base leading-relaxed" data-testid="ask">
          {mail.ask}
        </p>
        {replying && (
          <div className="space-y-2">
            <Textarea
              rows={2}
              autoFocus
              placeholder={COPY.gistPlaceholder}
              className="min-h-0 text-sm"
              onChange={(e) => void compose(e.target.value)}
            />
            <p className="min-h-9 rounded-md bg-muted px-3 py-2 text-sm" aria-label={COPY.draftLabel} data-testid="draft">
              {draft}
            </p>
          </div>
        )}
        <div className="flex gap-2">
          {replying ? (
            <Button className="h-11 flex-1" onClick={() => onSend(mail, draft)}>
              {COPY.send}
            </Button>
          ) : (
            <Button className="h-11 flex-1" onClick={() => setReplying(true)}>
              {COPY.reply}
            </Button>
          )}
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
