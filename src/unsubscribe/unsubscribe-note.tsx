import { UNSUBSCRIBE_COPY } from "@/unsubscribe/copy"
import type { UnsubscribeOutcome, UnsubscribeResult } from "@/unsubscribe/model"

export interface UnsubscribeNoteData {
  senderName: string
  result: UnsubscribeResult
}

function outcomeLine(outcome: UnsubscribeOutcome, dropAfter: boolean) {
  const drop = dropAfter ? UNSUBSCRIBE_COPY.dropOn : ""
  if (outcome.status.state === "failed" && outcome.status.reason) {
    return UNSUBSCRIBE_COPY.failed(outcome.account, outcome.status.reason) + drop
  }
  return UNSUBSCRIBE_COPY.waiting(outcome.account, outcome.way) + drop
}

export function UnsubscribeNote({ note, onClose }: { note: UnsubscribeNoteData; onClose: () => void }) {
  const { outcomes, dropAfter } = note.result
  const done = outcomes.filter((o) => o.status.state === "unsubscribed").length
  const open = outcomes.filter((o) => o.status.state !== "unsubscribed")
  return (
    <div role="status" className="fixed inset-x-3 bottom-[calc(var(--tab-bar-space)+1rem)] z-40 rounded-xl border bg-background shadow-lg">
      <button type="button" onClick={onClose} className="block min-h-11 w-full p-4 text-left">
        <span className="block font-medium">{UNSUBSCRIBE_COPY.resultTitle(note.senderName, done)}</span>
        {open.map((o) => (
          <span key={o.account} className="block text-sm wrap-anywhere text-muted-foreground">
            {outcomeLine(o, dropAfter)}
          </span>
        ))}
      </button>
    </div>
  )
}
