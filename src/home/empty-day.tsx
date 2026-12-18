import { Check } from "lucide-react"
import { appPath } from "@/base-path"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { COPY } from "@/home/copy"
import { formatCount } from "@/home/format"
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

export const ARCHIVE_PATH = "/archive"

export function ArchiveEntryCard({ backlog }: { backlog: number }) {
  return (
    <Card className="py-4">
      <CardContent className="flex items-center justify-between gap-2 px-4">
        <div className="text-sm">
          <p className="font-medium">{COPY.archiveTitle}</p>
          <p className="text-muted-foreground">{COPY.archiveLeft(formatCount(backlog))}</p>
        </div>
        <Button variant="outline" className="h-11" asChild>
          <a href={appPath(ARCHIVE_PATH)}>{COPY.archiveStart}</a>
        </Button>
      </CardContent>
    </Card>
  )
}
