import { useRef, useState } from "react"
import { Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { ARCHIVE_COPY } from "@/archive/copy"
import { formatCount } from "@/home/format"
import { trashCount } from "@/mail/archive"
import type { ArchiveSender, ArchiveSummary, TrashBatch } from "@/mail/archive"
import type { MailSource } from "@/mail/source"
import { UNSUBSCRIBE_COPY } from "@/unsubscribe/copy"
import { canUnsubscribe, canUnsubscribeAtOnce, rowState, unsubscribedCount } from "@/unsubscribe/model"
import type { SenderUnsubscribe, UnsubscribeWay } from "@/unsubscribe/model"

interface DoneRow {
  sender: ArchiveSender
  batch: TrashBatch
  unsubscribed?: number
}

const WAY_ORDER: ReadonlyArray<UnsubscribeWay> = ["one-click", "mail", "link", "none"]

function wayNote(unsubscribe: SenderUnsubscribe) {
  const state = rowState(unsubscribe)
  if (state === "guarded") return undefined
  if (state === "done") return UNSUBSCRIBE_COPY.done
  const open = unsubscribe.mailboxes.filter(canUnsubscribe).map((m) => m.way)
  return UNSUBSCRIBE_COPY.ways[WAY_ORDER.find((way) => open.includes(way)) ?? "none"]
}

function doneText({ sender, batch, unsubscribed }: DoneRow) {
  const n = formatCount(batch.ids.length)
  return unsubscribed
    ? ARCHIVE_COPY.doneUnsubscribe(sender.name, n, unsubscribed)
    : ARCHIVE_COPY.done(sender.name, n)
}

function DoneLine({ row, onUndo }: { row: DoneRow; onUndo: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 py-3 text-sm text-muted-foreground">
      <span>
        <Check className="mr-1 inline size-4" />
        {doneText(row)}
      </span>
      <Button variant="ghost" className="h-11" onClick={onUndo}>
        {ARCHIVE_COPY.undo}
      </Button>
    </div>
  )
}

interface SenderRowProps {
  sender: ArchiveSender
  busy: boolean
  onTrash: () => void
  onSkip: () => void
}

function SenderRow({ sender, busy, onTrash, onSkip }: SenderRowProps) {
  const [previewing, setPreviewing] = useState(false)
  const way = wayNote(sender.unsubscribe)
  const n = formatCount(trashCount(sender))
  return (
    <div className="py-4" data-testid="archive-sender">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 font-medium">{sender.name}</p>
        {way && <span className="shrink-0 text-xs text-muted-foreground">{way}</span>}
      </div>
      <p className="text-5xl font-semibold tabular-nums">
        {formatCount(sender.count)}
        <span className="ml-2 text-base font-normal text-muted-foreground">{ARCHIVE_COPY.unit}</span>
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {UNSUBSCRIBE_COPY.withAccounts(
          ARCHIVE_COPY.meta(sender.kind, formatCount(sender.unread)) +
            (sender.kept > 0 ? ARCHIVE_COPY.kept(formatCount(sender.kept)) : ""),
          sender.unsubscribe.mailboxes.length
        )}
      </p>
      <p className="text-xs break-all text-muted-foreground">
        {sender.accounts.join(ARCHIVE_COPY.accountSeparator)}
      </p>
      {previewing && (
        <ul className="mt-2 list-disc pl-5 text-sm">
          {sender.preview.map((subject) => (
            <li key={subject}>{subject}</li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex gap-2">
        <Button className="h-11 flex-1" onClick={onTrash} disabled={busy || trashCount(sender) === 0}>
          {canUnsubscribeAtOnce(sender.unsubscribe) ? ARCHIVE_COPY.trashUnsubscribe(n) : ARCHIVE_COPY.trash(n)}
        </Button>
        <Button variant="outline" className="h-11" onClick={() => setPreviewing(!previewing)}>
          {ARCHIVE_COPY.preview}
        </Button>
        <Button variant="ghost" className="h-11" onClick={onSkip}>
          {ARCHIVE_COPY.skip}
        </Button>
      </div>
    </div>
  )
}

interface ArchiveScreenProps {
  initial: ArchiveSummary
  source: MailSource
  onSummary?: (summary: ArchiveSummary) => void
}

export function ArchiveScreen({ initial, source, onSummary }: ArchiveScreenProps) {
  const [summary, setSummary] = useState(initial)
  const [done, setDone] = useState<Array<DoneRow>>([])
  const [skipped, setSkipped] = useState<Array<string>>([])
  const [busy, setBusy] = useState(false)
  const running = useRef(false)

  const refresh = async () => {
    const next = await source.archiveSenders()
    setSummary(next)
    onSummary?.(next)
  }

  const trashAndUnsubscribe = async (sender: ArchiveSender): Promise<DoneRow> => {
    const accounts = sender.unsubscribe.mailboxes.filter(canUnsubscribe).map((m) => m.account)
    const result = await source.unsubscribe({ senderId: sender.id, accounts, dropAfter: false })
    const unsubscribed = unsubscribedCount(result.outcomes)
    const batch = await source.trashSender(sender.id, { alwaysDrop: unsubscribed === 0 })
    return { sender, batch, unsubscribed }
  }

  const trash = async (sender: ArchiveSender) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      const row = canUnsubscribeAtOnce(sender.unsubscribe)
        ? await trashAndUnsubscribe(sender)
        : { sender, batch: await source.trashSender(sender.id) }
      setDone((rows) => [...rows, row])
      await refresh()
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  const undo = async (row: DoneRow) => {
    await source.undoTrash(row.batch)
    setDone((rows) => rows.filter((d) => d !== row))
    await refresh()
  }

  const handled = new Set([...skipped, ...done.map((d) => d.sender.id)])
  const open = summary.senders.filter((s) => !handled.has(s.id))

  return (
    <main className="pb-4">
      <p className="px-4 pt-3 pb-2 text-xs text-muted-foreground">
        {ARCHIVE_COPY.guardLine(formatCount(summary.guarded))}
      </p>
      <Card className="mx-3 py-1">
        <CardContent className="px-4">
          {done.map((row) => (
            <DoneLine key={row.sender.id} row={row} onUndo={() => void undo(row)} />
          ))}
          {open.map((sender, i) => (
            <div key={sender.id}>
              {(i > 0 || done.length > 0) && <Separator />}
              <SenderRow
                sender={sender}
                busy={busy}
                onTrash={() => void trash(sender)}
                onSkip={() => setSkipped([...skipped, sender.id])}
              />
            </div>
          ))}
        </CardContent>
      </Card>
    </main>
  )
}
