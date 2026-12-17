import { Card, CardContent } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { COPY } from "@/home/copy"
import type { NewSender, SenderRule } from "@/mail/source"

const RULE_ORDER: Array<SenderRule> = ["keep", "look", "drop"]

interface NewSendersProps {
  senders: Array<NewSender>
  choices: Record<string, SenderRule | undefined>
  onChoose: (senderId: string, rule: SenderRule | undefined) => void
}

function isRule(value: string): value is SenderRule {
  return (RULE_ORDER as Array<string>).includes(value)
}

export function NewSenders({ senders, choices, onChoose }: NewSendersProps) {
  return (
    <Card className="py-1">
      <CardContent className="px-4">
        {senders.map((s, i) => (
          <div key={s.id} data-testid="new-sender">
            {i > 0 && <Separator />}
            <div className="py-3">
              <p className="font-medium">
                {s.name} <span className="font-normal text-muted-foreground">{COPY.senderMeta(s.count, s.kind)}</span>
              </p>
              <p className="truncate text-sm text-muted-foreground">{s.lastSubject}</p>
              <ToggleGroup
                type="single"
                variant="outline"
                spacing={0}
                value={choices[s.id] ?? ""}
                onValueChange={(v) => onChoose(s.id, isRule(v) ? v : undefined)}
                className="mt-2 w-full"
                aria-label={s.name}
              >
                {RULE_ORDER.map((r) => (
                  <ToggleGroupItem
                    key={r}
                    value={r}
                    className="h-11 flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                  >
                    {COPY.rules[r]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
