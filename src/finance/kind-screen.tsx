import { FINANCE_COPY } from "@/finance/copy"
import { DocumentList, GmailSearchLine, PageHead, SearchBox } from "@/finance/parts"
import { FINANCE_PATH } from "@/finance/paths"
import { useFinanceSearch } from "@/finance/use-finance-search"
import { formatCount } from "@/home/format"
import type { FinanceKind } from "@/mail/finance"
import type { FinanceDocument, MailSource } from "@/mail/source"

interface FinanceKindScreenProps {
  kind: FinanceKind
  docs: Array<FinanceDocument>
  source: MailSource
}

export function FinanceKindScreen({ kind, docs, source }: FinanceKindScreenProps) {
  const { text, docs: found, search } = useFinanceSearch(source, docs, kind.kind)

  return (
    <main className="min-h-dvh space-y-3 overflow-x-hidden bg-muted/40 pb-6">
      <PageHead title={FINANCE_COPY.kindTitle(kind.kind, formatCount(docs.length))} backHref={FINANCE_PATH} />
      <div className="space-y-3 px-3">
        <SearchBox
          placeholder={FINANCE_COPY.searchKind(kind.kind)}
          value={text}
          onSearch={(next) => void search(next)}
        />
        <DocumentList docs={found} />
        <GmailSearchLine text={text} />
      </div>
    </main>
  )
}
