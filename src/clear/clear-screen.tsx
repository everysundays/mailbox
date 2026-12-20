import { useState } from "react"
import { ArchiveScreen } from "@/archive/archive-screen"
import { CLEAR_COPY } from "@/clear/copy"
import { CLEAR_VIEWS, isClearView } from "@/clear/view"
import type { ClearView } from "@/clear/view"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { FinanceScreen } from "@/finance/finance-screen"
import { formatCount } from "@/home/format"
import type { ArchiveSummary } from "@/mail/archive"
import type { FinanceAction, FinanceDocument, MailSource } from "@/mail/source"

const TITLE_ID = "clear-title"

export interface ClearData {
  archive: ArchiveSummary
  actions: Array<FinanceAction>
  docs: Array<FinanceDocument>
}

interface ClearScreenProps {
  view: ClearView
  data: ClearData
  source: MailSource
  onView: (view: ClearView) => void
}

export function ClearScreen({ view, data, source, onView }: ClearScreenProps) {
  const [archive, setArchive] = useState(data.archive)
  const counts: Record<ClearView, number> = { archive: archive.total, money: data.docs.length }

  return (
    <div className="min-h-dvh bg-muted/40">
      <header className="bg-bar px-4 pt-4 pb-4 text-bar-foreground">
        <h1 id={TITLE_ID} className="text-2xl font-semibold">
          {CLEAR_COPY.title}
        </h1>
      </header>
      <ToggleGroup
        type="single"
        spacing={1}
        aria-labelledby={TITLE_ID}
        value={view}
        onValueChange={(next) => isClearView(next) && onView(next)}
        className="mx-3 mt-3 grid w-auto grid-cols-2 gap-0 rounded-lg border bg-background p-1"
      >
        {CLEAR_VIEWS.map((option) => (
          <ToggleGroupItem
            key={option}
            value={option}
            className="h-11 w-full rounded-md text-muted-foreground data-[state=on]:font-semibold data-[state=on]:text-foreground"
          >
            {CLEAR_COPY.views[option](formatCount(counts[option]))}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {view === "archive" ? (
        <ArchiveScreen initial={archive} source={source} onSummary={setArchive} />
      ) : (
        <FinanceScreen actions={data.actions} docs={data.docs} source={source} />
      )}
    </div>
  )
}
