import { useRef, useState } from "react"
import { Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { ARCHIVE_COPY } from "@/archive/copy"
import { formatCount } from "@/home/format"
import { ALWAYS_DROP, trashCount } from "@/mail/archive"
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

function DoneActions({ row, onUndo }: { row: DoneRow; onUndo: () => void }) {
  return (
    <div className="mt-3 flex items-center gap-2" data-testid="archive-done">
      <p className="min-w-0 flex-1 text-sm text-muted-foreground">
        <Check className="mr-1 inline size-4" />
        {doneText(row)}
      </p>
      <Button variant="outline" className="h-11" onClick={onUndo}>
        {ARCHIVE_COPY.undo}
      </Button>
      <Button variant="ghost" className="invisible h-11" tabIndex={-1} aria-hidden>
        {ARCHIVE_COPY.skip}
      </Button>
    </div>
  )
}

interface SenderRowProps {
  sender: ArchiveSender
  done?: DoneRow
  busy: boolean
  onTrash: () => void
  onSkip: () => void
  onUndo: () => void
}

function SenderRow({ sender, done, busy, onTrash, onSkip, onUndo }: SenderRowProps) {
  const [previewing, setPreviewing] = useState(false)
  const way = wayNote(sender.unsubscribe)
  const n = formatCount(trashCount(sender))
  return (
    <div className="py-4" data-testid="archive-sender">
      <div className={done ? "opacity-40" : undefined}>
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
      </div>
      {done ? (
        <DoneActions row={done} onUndo={onUndo} />
      ) : (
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
      )}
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
  const [order, setOrder] = useState(() => initial.senders.map((s) => s.id))
  const running = useRef(false)

  const refresh = async () => {
    const next = await source.archiveSenders()
    setSummary(next)
    setOrder((ids) => [...ids, ...next.senders.map((s) => s.id).filter((id) => !ids.includes(id))])
    onSummary?.(next)
  }

  const trashAndUnsubscribe = async (sender: ArchiveSender): Promise<DoneRow> => {
    const accounts = sender.unsubscribe.mailboxes.filter(canUnsubscribe).map((m) => m.account)
    const result = await source.unsubscribe({ senderId: sender.id, accounts })
    const unsubscribed = unsubscribedCount(result.outcomes)
    const batch = await source.trashSender(sender.id, {
      alwaysDrop: unsubscribed === 0,
      shownIds: sender.trashable,
    })
    return { sender, batch, unsubscribed }
  }

  const trash = async (sender: ArchiveSender) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      const row = canUnsubscribeAtOnce(sender.unsubscribe)
        ? await trashAndUnsubscribe(sender)
        : { sender, batch: await source.trashSender(sender.id, { ...ALWAYS_DROP, shownIds: sender.trashable }) }
      setDone((rows) => [...rows, row])
      await refresh()
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  const undo = async (row: DoneRow) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      await source.undoTrash(row.batch)
      setDone((rows) => rows.filter((d) => d !== row))
      await refresh()
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  const doneById = new Map(done.map((row) => [row.sender.id, row]))
  const senderById = new Map(summary.senders.map((s) => [s.id, s]))
  const rows = order
    .filter((id) => !skipped.includes(id))
    .map((id) => ({ sender: doneById.get(id)?.sender ?? senderById.get(id), done: doneById.get(id) }))
    .filter((row): row is { sender: ArchiveSender; done: DoneRow | undefined } => row.sender !== undefined)

  return (
    <main className="pb-4">
      <p className="px-4 pt-3 pb-2 text-xs text-muted-foreground">
        {ARCHIVE_COPY.guardLine(formatCount(summary.guarded))}
      </p>
      <Card className="mx-3 py-1">
        <CardContent className="px-4">
          {rows.map(({ sender, done: row }, i) => (
            <div key={sender.id}>
              {i > 0 && <Separator />}
              <SenderRow
                sender={sender}
                done={row}
                busy={busy}
                onTrash={() => void trash(sender)}
                onSkip={() => setSkipped([...skipped, sender.id])}
                onUndo={() => row && void undo(row)}
              />
            </div>
          ))}
        </CardContent>
      </Card>
    </main>
  )
}
