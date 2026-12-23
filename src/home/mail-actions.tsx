import type { ComponentProps } from "react"
import { Archive, ArrowDown, ArrowUp, Clock, ExternalLink, Reply, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { COPY } from "@/home/copy"
import { GmailAnchor } from "@/mail/gmail-anchor"

const ACTIVE = "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground"

export function Action({ active = false, className, ...props }: ComponentProps<typeof Button> & { active?: boolean }) {
  return (
    <Button
      variant="ghost"
      className={cn(
        "h-15 min-w-0 flex-col gap-1 rounded-none border-0 border-l border-border px-0 first:border-l-0 text-[0.6875rem] whitespace-normal [&_svg:not([class*='size-'])]:size-5",
        active && ACTIVE,
        className
      )}
      {...props}
    />
  )
}

export type PriorityMove = "raise" | "release" | "lower"

const PRIORITY_MOVES = {
  raise: { Icon: ArrowUp, label: COPY.raisePriority },
  release: { Icon: ArrowDown, label: COPY.releasePriority },
  lower: { Icon: ArrowDown, label: COPY.lowerPriority },
}

interface MailActionsProps {
  gmailUrl: string
  replying: boolean
  priorityMove: PriorityMove
  onTrash: () => void
  onArchive: () => void
  onReply: () => void
  onPriority: () => void
  onSnooze: () => void
}

export function MailActions({ gmailUrl, replying, priorityMove, ...on }: MailActionsProps) {
  const { Icon, label } = PRIORITY_MOVES[priorityMove]
  return (
    <div
      className={cn("grid grid-cols-6 border-t", !replying && "overflow-hidden rounded-b-xl")}
      data-testid="mail-actions"
    >
      <Action onClick={on.onTrash}>
        <Trash2 />
        {COPY.trash}
      </Action>
      <Action onClick={on.onArchive}>
        <Archive />
        {COPY.archive}
      </Action>
      <Action active={replying} aria-pressed={replying} onClick={on.onReply}>
        <Reply />
        {COPY.reply}
      </Action>
      <Action asChild>
        <GmailAnchor href={gmailUrl}>
          <ExternalLink />
          {COPY.goSee}
        </GmailAnchor>
      </Action>
      <Action active={priorityMove === "release"} onClick={on.onPriority}>
        <Icon />
        {label}
      </Action>
      <Action onClick={on.onSnooze}>
        <Clock />
        {COPY.snooze}
      </Action>
    </div>
  )
}
