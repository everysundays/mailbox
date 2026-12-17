import { useState } from "react"
import { Check, MailX } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer"
import { UNSUBSCRIBE_COPY } from "@/unsubscribe/copy"
import { canUnsubscribe, isUnsubscribed, rowState } from "@/unsubscribe/model"
import type { SenderMailbox, SenderUnsubscribe, UnsubscribeRequest } from "@/unsubscribe/model"

interface UnsubscribeControlProps {
  senderId: string
  senderName: string
  unsubscribe: SenderUnsubscribe
  onUnsubscribe: (request: UnsubscribeRequest) => Promise<void>
}

function wayText(mailbox: SenderMailbox) {
  return isUnsubscribed(mailbox) ? UNSUBSCRIBE_COPY.done : UNSUBSCRIBE_COPY.ways[mailbox.way]
}

function openAccounts(unsubscribe: SenderUnsubscribe) {
  return unsubscribe.mailboxes.filter(canUnsubscribe).map((m) => m.account)
}

function toggled(list: Array<string>, item: string, on: boolean) {
  return on ? [...list, item] : list.filter((x) => x !== item)
}

interface MailboxRowProps {
  mailbox: SenderMailbox
  checked: boolean
  onCheck: (on: boolean) => void
}

function MailboxRow({ mailbox, checked, onCheck }: MailboxRowProps) {
  return (
    <label className="flex h-12 items-center gap-3">
      <Checkbox
        className="size-5"
        checked={checked}
        disabled={!canUnsubscribe(mailbox)}
        onCheckedChange={(state) => onCheck(state === true)}
      />
      <span className="min-w-0 flex-1 truncate">{mailbox.account}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{wayText(mailbox)}</span>
    </label>
  )
}

export function UnsubscribeControl({ senderId, senderName, unsubscribe, onUnsubscribe }: UnsubscribeControlProps) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Array<string>>([])
  const [dropAfter, setDropAfter] = useState(true)
  const [running, setRunning] = useState(false)
  const state = rowState(unsubscribe)

  if (state === "guarded") return null
  if (state === "done") {
    return (
      <Badge variant="secondary" className="shrink-0">
        <Check />
        {UNSUBSCRIBE_COPY.done}
      </Badge>
    )
  }
  if (state === "no-way") return <span className="shrink-0 text-xs text-muted-foreground">{UNSUBSCRIBE_COPY.noWay}</span>

  const changeOpen = (next: boolean) => {
    if (next) {
      setPicked(openAccounts(unsubscribe))
      setDropAfter(true)
    }
    setOpen(next)
  }

  const submit = async () => {
    setRunning(true)
    try {
      await onUnsubscribe({ senderId, accounts: picked, dropAfter })
      setOpen(false)
    } catch (cause) {
      console.error(new Error(`unsubscribing ${senderId} from ${picked.length} accounts failed`, { cause }))
    } finally {
      setRunning(false)
    }
  }

  return (
    <Drawer open={open} onOpenChange={changeOpen}>
      <DrawerTrigger asChild>
        <Button variant="outline" className="h-11">
          <MailX />
          {UNSUBSCRIBE_COPY.button}
        </Button>
      </DrawerTrigger>
      <DrawerContent>
        <div className="px-4 pt-3">
          <DrawerTitle className="text-lg font-semibold">{UNSUBSCRIBE_COPY.sheetTitle(senderName)}</DrawerTitle>
          <DrawerDescription>{UNSUBSCRIBE_COPY.sheetNote(unsubscribe.mailboxes.length)}</DrawerDescription>
          <div className="mt-3 space-y-1">
            {unsubscribe.mailboxes.map((mailbox) => (
              <MailboxRow
                key={mailbox.account}
                mailbox={mailbox}
                checked={picked.includes(mailbox.account)}
                onCheck={(on) => setPicked((list) => toggled(list, mailbox.account, on))}
              />
            ))}
          </div>
          <label className="mt-2 flex h-12 items-center gap-3 border-t pt-2">
            <Checkbox className="size-5" checked={dropAfter} onCheckedChange={(s) => setDropAfter(s === true)} />
            <span>{UNSUBSCRIBE_COPY.dropAfter}</span>
          </label>
        </div>
        <DrawerFooter>
          <Button className="h-12 w-full text-base" disabled={picked.length === 0 || running} onClick={() => void submit()}>
            {running ? UNSUBSCRIBE_COPY.running : UNSUBSCRIBE_COPY.submit(picked.length)}
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}
