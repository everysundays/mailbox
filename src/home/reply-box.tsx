import { Check, RotateCcw, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { COPY } from "@/home/copy"
import type { ReplyDraft } from "@/home/use-reply-draft"

interface DraftActions {
  sending: boolean
  onSend: (body: string) => void
  onWriteAgain: () => void
  onDiscard: () => void
}

function DraftTooltip({ draft, sending, onSend, onWriteAgain, onDiscard }: DraftActions & { draft: ReplyDraft }) {
  const ready = draft.state === "ready"
  return (
    <div
      className="absolute inset-x-3 bottom-full z-20 mb-3 rounded-xl border bg-popover text-popover-foreground shadow-xl"
      data-testid="draft-tooltip"
    >
      <p
        className="max-h-40 overflow-y-auto px-4 py-3 text-base leading-relaxed wrap-anywhere whitespace-pre-wrap"
        aria-live="polite"
        aria-label={COPY.draftLabel}
        data-testid="draft"
      >
        {ready ? draft.text : draft.state === "failed" ? COPY.draftFailed : COPY.draftWriting}
      </p>
      <div className="grid grid-cols-3 gap-2 px-3 pb-3">
        <Button className="h-11" disabled={!ready || sending} onClick={() => ready && onSend(draft.text)}>
          <Check />
          {COPY.send}
        </Button>
        <Button variant="outline" className="h-11" disabled={draft.state === "writing" || sending} onClick={onWriteAgain}>
          <RotateCcw />
          {COPY.writeAgain}
        </Button>
        <Button variant="outline" className="h-11" disabled={sending} onClick={onDiscard}>
          <Trash2 />
          {COPY.trash}
        </Button>
      </div>
      <span className="absolute -bottom-1.5 left-8 size-3 rotate-45 border-r border-b bg-popover" aria-hidden />
    </div>
  )
}

interface ReplyBoxProps extends DraftActions {
  gist: string
  draft: ReplyDraft
  onType: (text: string) => void
}

export function ReplyBox({ gist, draft, onType, ...actions }: ReplyBoxProps) {
  return (
    <div className="relative border-t">
      {draft.state !== "none" && <DraftTooltip draft={draft} {...actions} />}
      <div className="p-3">
        <Textarea
          rows={2}
          autoFocus
          value={gist}
          readOnly={actions.sending}
          placeholder={COPY.gistPlaceholder}
          onChange={(e) => onType(e.target.value)}
        />
      </div>
    </div>
  )
}
