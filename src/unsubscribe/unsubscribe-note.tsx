import type { ChoiceNote } from "@/home/use-new-senders"
import { UNSUBSCRIBE_COPY } from "@/unsubscribe/copy"
import { unsubscribedCount } from "@/unsubscribe/model"
import type { UnsubscribeOutcome } from "@/unsubscribe/model"

function whyNot({ way, status }: UnsubscribeOutcome) {
  if (status.reason) return UNSUBSCRIBE_COPY.reasons[status.reason]
  return way === "mail" ? UNSUBSCRIBE_COPY.byMail : UNSUBSCRIBE_COPY.byLink
}

function noteLines({ senderName, outcomes }: ChoiceNote) {
  if (!outcomes) return { title: UNSUBSCRIBE_COPY.notSaved(senderName), lines: [] }
  const done = unsubscribedCount(outcomes)
  const open = outcomes.filter((outcome) => outcome.status.state !== "unsubscribed")
  return {
    title: done === 0 ? UNSUBSCRIBE_COPY.failed(senderName) : UNSUBSCRIBE_COPY.partly(senderName, done, outcomes.length),
    lines: [
      ...open.map((outcome) => UNSUBSCRIBE_COPY.reasonLine(outcome.account, whyNot(outcome))),
      ...(open.some(({ status }) => status.reason !== "guarded") ? [UNSUBSCRIBE_COPY.stillDropped] : []),
    ],
  }
}

export function UnsubscribeNote({ note, onClose }: { note: ChoiceNote; onClose: () => void }) {
  const { title, lines } = noteLines(note)
  return (
    <div role="status" className="fixed inset-x-3 bottom-[calc(var(--tab-bar-space)+1rem)] z-40 rounded-xl border bg-background shadow-lg">
      <button type="button" onClick={onClose} className="block min-h-11 w-full p-4 text-left">
        <span className="block font-medium wrap-anywhere">{title}</span>
        {lines.map((line) => (
          <span key={line} className="block text-sm wrap-anywhere text-muted-foreground">
            {line}
          </span>
        ))}
      </button>
    </div>
  )
}
