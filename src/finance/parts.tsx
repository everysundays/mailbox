import { ChevronLeft, ExternalLink, Search } from "lucide-react"
import { appPath } from "@/base-path"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { FINANCE_COPY } from "@/finance/copy"
import { formatDate } from "@/home/format"
import { GmailAnchor } from "@/mail/gmail-anchor"
import { gmailSearchUrl } from "@/mail/gmail-link"
import type { FinanceDocument } from "@/mail/source"

export function PageHead({ title, backHref }: { title: string; backHref: string }) {
  return (
    <header className="flex items-center gap-1 bg-bar px-2 pt-3 pb-3 text-bar-foreground">
      <Button variant="ghost" size="icon" className="size-11 hover:bg-bar-foreground/10 hover:text-bar-foreground" aria-label={FINANCE_COPY.back} asChild>
        <a href={appPath(backHref)}>
          <ChevronLeft />
        </a>
      </Button>
      <h1 className="text-xl font-semibold">{title}</h1>
    </header>
  )
}

interface SearchBoxProps {
  placeholder: string
  value: string
  onSearch: (text: string) => void
}

export function SearchBox({ placeholder, value, onSearch }: SearchBoxProps) {
  return (
    <div className="relative">
      <Search className="absolute top-3.5 left-3 size-4 text-muted-foreground" />
      <Input
        className="h-11 bg-background pl-9"
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(e) => onSearch(e.target.value)}
      />
    </div>
  )
}

function DocumentRow({ doc }: { doc: FinanceDocument }) {
  return (
    <div className="flex items-center gap-2 py-2.5 text-sm" data-testid="finance-document">
      <div className="min-w-0 flex-1">
        <p className="truncate">
          <span className="text-muted-foreground">
            {doc.from}
            {FINANCE_COPY.separator}
          </span>
          {doc.fact}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {formatDate(new Date(doc.date))}
          {FINANCE_COPY.separator}
          {doc.account}
        </p>
      </div>
      <Button variant="ghost" size="icon" className="size-11" aria-label={FINANCE_COPY.openInGmail} asChild>
        <GmailAnchor href={doc.gmailUrl}>
          <ExternalLink />
        </GmailAnchor>
      </Button>
    </div>
  )
}

export function DocumentList({ docs }: { docs: Array<FinanceDocument> }) {
  if (docs.length === 0) return null
  return (
    <Card className="py-0">
      <CardContent className="px-4">
        {docs.map((doc, i) => (
          <div key={doc.id}>
            {i > 0 && <Separator />}
            <DocumentRow doc={doc} />
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

export function GmailSearchLine({ text }: { text: string }) {
  return (
    <GmailAnchor
      className="inline-flex min-h-11 items-center px-1 text-xs text-muted-foreground underline-offset-4 hover:underline"
      href={gmailSearchUrl(text)}
    >
      {FINANCE_COPY.searchGmail}
    </GmailAnchor>
  )
}
