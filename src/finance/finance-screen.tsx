import { appPath } from "@/base-path"
import { Card, CardContent } from "@/components/ui/card"
import { FINANCE_COPY } from "@/finance/copy"
import { DocumentList, GmailSearchLine, PageHead, SearchBox } from "@/finance/parts"
import { HOME_PATH, financeKindPath } from "@/finance/paths"
import { useFinanceSearch } from "@/finance/use-finance-search"
import { formatCount } from "@/home/format"
import { financeShelves, latestFact } from "@/mail/finance"
import type { FinanceShelf } from "@/mail/finance"
import type { FinanceAction, FinanceDocument, MailSource } from "@/mail/source"

function MustLook({ action }: { action: FinanceAction }) {
  return (
    <Card className="border-2 border-foreground py-4 ring-0" data-testid="must-look">
      <CardContent className="px-4">
        <p className="text-xs font-medium">{FINANCE_COPY.mustLook}</p>
        <p className="mt-1 text-lg font-semibold">{action.fact}</p>
        <p className="truncate text-xs text-muted-foreground">
          {action.from}
          {FINANCE_COPY.separator}
          {action.account}
        </p>
      </CardContent>
    </Card>
  )
}

function ShelfCard({ shelf }: { shelf: FinanceShelf }) {
  return (
    <a href={appPath(financeKindPath(shelf.slug))} className="block min-w-0 rounded-xl" data-testid="finance-shelf">
      <Card className="h-full gap-1 py-4">
        <CardContent className="px-4">
          <p className="text-sm text-muted-foreground">{shelf.kind}</p>
          <p className="text-3xl font-semibold tabular-nums">{formatCount(shelf.count)}</p>
          {shelf.latest && (
            <p className="mt-1 truncate text-xs text-muted-foreground">{FINANCE_COPY.latest(latestFact(shelf.latest))}</p>
          )}
        </CardContent>
      </Card>
    </a>
  )
}

interface FinanceScreenProps {
  actions: Array<FinanceAction>
  docs: Array<FinanceDocument>
  source: MailSource
}

export function FinanceScreen({ actions, docs, source }: FinanceScreenProps) {
  const { text, docs: found, search } = useFinanceSearch(source, [])
  const searching = text.trim().length > 0

  return (
    <main className="min-h-dvh space-y-3 overflow-x-hidden bg-muted/40 pb-6">
      <PageHead title={FINANCE_COPY.title} backHref={HOME_PATH} />
      <div className="space-y-3 px-3">
        {actions.map((action) => (
          <MustLook key={action.id} action={action} />
        ))}
        <div className="grid grid-cols-2 gap-3">
          {financeShelves(docs).map((shelf) => (
            <ShelfCard key={shelf.slug} shelf={shelf} />
          ))}
        </div>
        <SearchBox placeholder={FINANCE_COPY.searchAll} value={text} onSearch={(next) => void search(next)} />
        {searching && <DocumentList docs={found} />}
        {searching && <GmailSearchLine text={text} />}
      </div>
    </main>
  )
}
