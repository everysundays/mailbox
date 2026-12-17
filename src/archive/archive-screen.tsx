import { useState } from "react"
import { Check, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { ARCHIVE_COPY } from "@/archive/copy"
import { formatCount } from "@/home/format"
import { trashCount } from "@/mail/archive"
import type { ArchiveSender, ArchiveSummary, TrashBatch } from "@/mail/archive"
import type { MailSource } from "@/mail/source"
import { UNSUBSCRIBE_COPY } from "@/unsubscribe/copy"
import type { UnsubscribeRequest } from "@/unsubscribe/model"
import { UnsubscribeControl } from "@/unsubscribe/unsubscribe-control"
import { UnsubscribeNote } from "@/unsubscribe/unsubscribe-note"
import type { UnsubscribeNoteData } from "@/unsubscribe/unsubscribe-note"

interface DoneRow {
  sender: ArchiveSender
  batch: TrashBatch
}

function DoneLine({ row, onUndo }: { row: DoneRow; onUndo: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 py-3 text-sm text-muted-foreground">
      <span>
        <Check className="mr-1 inline size-4" />
        {ARCHIVE_COPY.done(row.sender.name, formatCount(row.batch.ids.length))}
      </span>
      <Button variant="ghost" className="h-11" onClick={onUndo}>
        {ARCHIVE_COPY.undo}
      </Button>
    </div>
  )
}

interface SenderRowProps {
  sender: ArchiveSender
  onTrash: () => void
  onSkip: () => void
  onUnsubscribe: (request: UnsubscribeRequest) => Promise<void>
}

function SenderRow({ sender, onTrash, onSkip, onUnsubscribe }: SenderRowProps) {
  const [previewing, setPreviewing] = useState(false)
  return (
    <div className="py-4">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 font-medium">{sender.name}</p>
        <UnsubscribeControl
          senderId={sender.id}
          senderName={sender.name}
          unsubscribe={sender.unsubscribe}
          onUnsubscribe={onUnsubscribe}
        />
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
        <Button className="h-11 flex-1" onClick={onTrash} disabled={trashCount(sender) === 0}>
          {ARCHIVE_COPY.trash(formatCount(trashCount(sender)))}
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
}

export function ArchiveScreen({ initial, source }: ArchiveScreenProps) {
  const [summary, setSummary] = useState(initial)
  const [done, setDone] = useState<Array<DoneRow>>([])
  const [skipped, setSkipped] = useState<Array<string>>([])
  const [note, setNote] = useState<UnsubscribeNoteData>()

  const refresh = async () => setSummary(await source.archiveSenders())

  const trash = async (sender: ArchiveSender) => {
    const batch = await source.trashSender(sender.id)
    setDone([...done, { sender, batch }])
    await refresh()
  }

  const undo = async (row: DoneRow) => {
    await source.undoTrash(row.batch)
    setDone(done.filter((d) => d !== row))
    await refresh()
  }

  const unsubscribe = async (sender: ArchiveSender, request: UnsubscribeRequest) => {
    const result = await source.unsubscribe(request)
    setNote({ senderName: sender.name, result })
    await refresh()
  }

  const handled = new Set([...skipped, ...done.map((d) => d.sender.id)])
  const open = summary.senders.filter((s) => !handled.has(s.id))

  return (
    <main className="min-h-dvh bg-muted/40 pb-4">
      <header className="px-4 pt-4">
        <h1 className="text-2xl font-semibold">{ARCHIVE_COPY.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{ARCHIVE_COPY.subtitle(formatCount(summary.total))}</p>
      </header>
      <div className="mx-3 mt-3 flex items-start gap-2 rounded-lg border bg-background p-3 text-sm">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        <span>{ARCHIVE_COPY.guard(formatCount(summary.guarded))}</span>
      </div>
      <Card className="mx-3 mt-3 py-1">
        <CardContent className="px-4">
          {done.map((row) => (
            <DoneLine key={row.sender.id} row={row} onUndo={() => void undo(row)} />
          ))}
          {open.map((sender, i) => (
            <div key={sender.id}>
              {(i > 0 || done.length > 0) && <Separator />}
              <SenderRow
                sender={sender}
                onTrash={() => void trash(sender)}
                onSkip={() => setSkipped([...skipped, sender.id])}
                onUnsubscribe={(request) => unsubscribe(sender, request)}
              />
            </div>
          ))}
        </CardContent>
      </Card>
      {note && <UnsubscribeNote note={note} onClose={() => setNote(undefined)} />}
    </main>
  )
}
