import { Button } from "@/components/ui/button"
import { COPY } from "@/home/copy"
import type { MailNote } from "@/home/use-mail-list"
import { useSecondTapGuard } from "@/home/use-second-tap-guard"

function MailNoteBar({ note }: { note: MailNote }) {
  const dropSecondTap = useSecondTapGuard(note.id)
  return (
    <div
      role="status"
      onClickCapture={dropSecondTap}
      className="flex items-center gap-2 rounded-xl border bg-background p-2 shadow-lg"
    >
      <button type="button" onClick={note.close} className="min-h-11 min-w-0 flex-1 px-2 text-left">
        <span className="line-clamp-2 font-medium wrap-anywhere">{note.text}</span>
      </button>
      {note.undo && (
        <Button variant="outline" className="h-11" onClick={note.undo}>
          {COPY.undo}
        </Button>
      )}
    </div>
  )
}

export function MailNotes({ failed, trashed }: { failed?: MailNote; trashed?: MailNote }) {
  return (
    <div className="sticky bottom-[calc(var(--tab-bar-space)+1rem)] z-40 mx-3 mb-4 space-y-2">
      {failed && <MailNoteBar key="failed" note={failed} />}
      {trashed && <MailNoteBar key="trashed" note={trashed} />}
    </div>
  )
}
