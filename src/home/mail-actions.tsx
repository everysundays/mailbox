import type { ComponentProps } from "react"
import { ArrowDown, Clock, ExternalLink, Reply, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { COPY } from "@/home/copy"
import { useSecondTapGuard } from "@/home/use-second-tap-guard"
import { GmailAnchor } from "@/mail/gmail-anchor"

const ACTIVE = "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground"

function Action({ active = false, className, ...props }: ComponentProps<typeof Button> & { active?: boolean }) {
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

interface MailActionsProps {
  gmailUrl: string
  replying: boolean
  low: boolean
  onTrash: () => void
  onReply: () => void
  onPriority: () => void
  onSnooze: () => void
}

export function MailActions({ gmailUrl, replying, low, onTrash, onReply, onPriority, onSnooze }: MailActionsProps) {
  const dropSecondTap = useSecondTapGuard(replying)
  return (
    <div
      className={cn("grid grid-cols-5 border-t", !replying && "overflow-hidden rounded-b-xl")}
      onClickCapture={dropSecondTap}
      data-testid="mail-actions"
    >
      <Action onClick={onTrash}>
        <Trash2 />
        {COPY.trash}
      </Action>
      <Action active={replying} aria-pressed={replying} onClick={onReply}>
        <Reply />
        {COPY.reply}
      </Action>
      <Action asChild>
        <GmailAnchor href={gmailUrl}>
          <ExternalLink />
          {COPY.goSee}
        </GmailAnchor>
      </Action>
      <Action active={low} aria-pressed={low} onClick={onPriority}>
        <ArrowDown />
        {COPY.lowerPriority}
      </Action>
      <Action onClick={onSnooze}>
        <Clock />
        {COPY.snooze}
      </Action>
    </div>
  )
}
