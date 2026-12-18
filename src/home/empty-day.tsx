import { Check } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { COPY } from "@/home/copy"
import type { AutoHandled } from "@/mail/source"

export function AutoHandledCard({ auto }: { auto: AutoHandled }) {
  return (
    <Card className="py-4">
      <CardContent className="flex items-center gap-3 px-4">
        <Check className="size-6 shrink-0" />
        <div className="text-sm">
          <p className="font-medium">{COPY.autoHandled(auto.deleted + auto.kept)}</p>
          <p className="text-muted-foreground">{COPY.autoHandledSplit(auto.deleted, auto.kept)}</p>
        </div>
      </CardContent>
    </Card>
  )
}
