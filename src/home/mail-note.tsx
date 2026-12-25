import { Button } from "@/components/ui/button"
import { COPY } from "@/home/copy"
import type { MailNote } from "@/home/use-mail-list"

function MailNoteBar({ note }: { note: MailNote }) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-xl border bg-background p-2 shadow-lg"
    >
      <button type="button" onClick={note.close} className="min-h-11 min-w-0 flex-1 px-2 text-left">
        <span className="line-clamp-2 font-medium wrap-anywhere">{note.text}</span>
        {note.detail && <span className="block text-sm wrap-anywhere text-muted-foreground">{note.detail}</span>}
      </button>
      {note.undo && (
        <Button variant="outline" className="h-11" onClick={note.undo}>
          {COPY.undo}
        </Button>
      )}
    </div>
  )
}

export function MailNotes({ failed, removed }: { failed?: MailNote; removed?: MailNote }) {
  return (
    <div className="sticky bottom-[calc(var(--tab-bar-space)+1rem)] z-40 mx-3 mb-4 space-y-2">
      {failed && <MailNoteBar key={failed.id} note={failed} />}
      {removed && <MailNoteBar key={removed.id} note={removed} />}
    </div>
  )
}
