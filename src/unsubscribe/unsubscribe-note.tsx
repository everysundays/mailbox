import { formatCount } from "@/home/format"
import type { ChoiceNote } from "@/home/use-new-senders"
import { UNSUBSCRIBE_COPY } from "@/unsubscribe/copy"
import { unsubscribedCount } from "@/unsubscribe/model"
import type { UnsubscribeOutcome } from "@/unsubscribe/model"

function whyNot({ way, status }: UnsubscribeOutcome) {
  if (status.reason) return UNSUBSCRIBE_COPY.reasons[status.reason]
  return way === "mail" ? UNSUBSCRIBE_COPY.byMail : UNSUBSCRIBE_COPY.byLink
}

function noteTitle(name: string, done: number, all: number) {
  if (done === all) return UNSUBSCRIBE_COPY.allDone(name)
  return done === 0 ? UNSUBSCRIBE_COPY.failed(name) : UNSUBSCRIBE_COPY.partly(name, done, all)
}

function noteLines({ senderName, dropped }: ChoiceNote) {
  if (!dropped) return { title: UNSUBSCRIBE_COPY.notSaved(senderName), lines: [] }
  const { outcomes, kept } = dropped
  const open = outcomes.filter((outcome) => outcome.status.state !== "unsubscribed")
  return {
    title: noteTitle(senderName, unsubscribedCount(outcomes), outcomes.length),
    lines: [
      ...open.map((outcome) => UNSUBSCRIBE_COPY.reasonLine(outcome.account, whyNot(outcome))),
      ...(kept > 0 ? [UNSUBSCRIBE_COPY.mailsKept(formatCount(kept))] : []),
      ...(open.some(({ status }) => status.reason !== "guarded") ? [UNSUBSCRIBE_COPY.stillDropped] : []),
    ],
  }
}

export function UnsubscribeNote({ note, onClose }: { note: ChoiceNote; onClose: () => void }) {
  const { title, lines } = noteLines(note)
  return (
    <div role="status" className="sticky bottom-[calc(var(--tab-bar-space)+1rem)] mx-3 mb-4 z-40 rounded-xl border bg-background shadow-lg">
      <button type="button" onClick={onClose} className="block min-h-11 w-full p-4 text-left">
        <span className="line-clamp-2 font-medium wrap-anywhere">{title}</span>
        {lines.map((line) => (
          <span key={line} className="block text-sm wrap-anywhere text-muted-foreground">
            {line}
          </span>
        ))}
      </button>
    </div>
  )
}
