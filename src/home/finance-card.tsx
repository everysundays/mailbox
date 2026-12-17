import { Search } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { COPY } from "@/home/copy"
import type { FinanceSummary } from "@/mail/source"

export function FinanceCard({ finance }: { finance: FinanceSummary }) {
  const kinds = finance.byKind.map((k) => `${k.kind} ${k.count}`).join(" · ")
  return (
    <Card className="py-3" data-testid="finance">
      <CardContent className="space-y-2 px-4 text-sm">
        {finance.actions.map((a) => (
          <div key={a.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0">
              <span className="text-muted-foreground">{a.from} · </span>
              {a.fact}
            </span>
            <Badge className="shrink-0">{COPY.mustLook}</Badge>
          </div>
        ))}
        {finance.actions.length > 0 && <Separator />}
        <div className="flex items-center justify-between gap-2 text-muted-foreground">
          <span>{COPY.financeFiled(finance.filed)}</span>
          <Search className="size-4 shrink-0" />
        </div>
        <p className="text-xs text-muted-foreground">{kinds}</p>
      </CardContent>
    </Card>
  )
}
