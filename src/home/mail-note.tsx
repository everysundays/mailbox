import { Button } from "@/components/ui/button"
import { COPY } from "@/home/copy"
import type { MailNote } from "@/home/use-mail-list"

export function MailNoteBar({ note, onClose }: { note: MailNote; onClose: () => void }) {
  return (
    <div
      role="status"
      className="sticky bottom-[calc(var(--tab-bar-space)+1rem)] z-40 mx-3 mb-4 flex items-center gap-2 rounded-xl border bg-background p-2 shadow-lg"
    >
      <button type="button" onClick={onClose} className="min-h-11 min-w-0 flex-1 px-2 text-left">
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
