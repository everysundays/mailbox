import { useEffect, useState } from "react"
import { LoaderCircle, Plus } from "lucide-react"
import { AlertsRow } from "@/alerts/alerts-row"
import { createAlertDevice } from "@/alerts/device"
import type { AlertDevice } from "@/alerts/device"
import { appPath } from "@/base-path"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerTitle } from "@/components/ui/drawer"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"
import { accountTone } from "@/mail/account-tone"
import type { AccountTone } from "@/mail/account-tone"
import type { Account, MailSource } from "@/mail/source"
import { SETTINGS_COPY } from "@/settings/copy"

const CONNECT_PATH = "/api/accounts/connect"
export const SYNC_POLL_MS = 3000
const THIS_DEVICE = createAlertDevice()

function AccountSign({ account, tone }: { account: Account; tone: AccountTone }) {
  if (account.syncing) {
    return (
      <span role="img" className="flex w-4 shrink-0 justify-center" aria-label={SETTINGS_COPY.syncing}>
        <LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-hidden />
      </span>
    )
  }
  if (account.state === "needs_login") {
    return (
      <span
        role="img"
        className="w-4 shrink-0 text-center font-semibold text-destructive"
        aria-label={SETTINGS_COPY.states.needs_login}
      >
        {SETTINGS_COPY.loginSign}
      </span>
    )
  }
  return (
    <span role="img" className="flex w-4 shrink-0 justify-center" aria-label={SETTINGS_COPY.states[account.state]}>
      <span
        className={cn("size-3 rounded-full", tone, account.state === "quiet" && "opacity-45")}
        data-testid="account-dot"
        aria-hidden
      />
    </span>
  )
}

function AccountRow({ account, tone, onRemove }: { account: Account; tone: AccountTone; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-3 py-2 text-sm" data-testid="account-row">
      <AccountSign account={account} tone={tone} />
      <p className="min-w-0 flex-1 truncate">{account.address}</p>
      {account.state === "needs_login" ? (
        <Button asChild variant="outline" className="h-11">
          <a href={account.loginUrl}>{SETTINGS_COPY.login}</a>
        </Button>
      ) : (
        <Button variant="ghost" className="h-11" onClick={onRemove}>
          {SETTINGS_COPY.remove}
        </Button>
      )}
    </div>
  )
}

interface RemoveDrawerProps {
  account: Account | undefined
  running: boolean
  onClose: () => void
  onConfirm: (account: Account) => void
}

function RemoveDrawer({ account, running, onClose, onConfirm }: RemoveDrawerProps) {
  return (
    <Drawer open={account !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DrawerContent>
        {account && (
          <>
            <div className="space-y-3 px-4 pt-5">
              <DrawerTitle className="text-base font-semibold">{SETTINGS_COPY.removeTitle(account.address)}</DrawerTitle>
              <DrawerDescription>{SETTINGS_COPY.removeNote}</DrawerDescription>
            </div>
            <DrawerFooter className="gap-3 pb-8">
              <Button variant="destructive" className="h-11 w-full" disabled={running} onClick={() => onConfirm(account)}>
                {SETTINGS_COPY.remove}
              </Button>
              <DrawerClose asChild>
                <Button variant="outline" className="h-11 w-full">
                  {SETTINGS_COPY.cancel}
                </Button>
              </DrawerClose>
            </DrawerFooter>
          </>
        )}
      </DrawerContent>
    </Drawer>
  )
}

interface SettingsScreenProps {
  initial: Array<Account>
  source: MailSource
  alerts?: AlertDevice
}

export function SettingsScreen({ initial, source, alerts = THIS_DEVICE }: SettingsScreenProps) {
  const [accounts, setAccounts] = useState(initial)
  const [asking, setAsking] = useState<Account>()
  const [running, setRunning] = useState(false)
  const anySyncing = accounts.some((account) => account.syncing)

  useEffect(() => {
    if (!anySyncing || running) return
    const timer = setInterval(() => {
      source.accounts().then(setAccounts, (cause: unknown) => {
        console.error(new Error("reloading the mail accounts failed", { cause }))
      })
    }, SYNC_POLL_MS)
    return () => clearInterval(timer)
  }, [anySyncing, running, source])

  const remove = async (account: Account) => {
    setRunning(true)
    try {
      await source.removeAccount(account.id)
      setAccounts(await source.accounts())
      setAsking(undefined)
    } catch (cause) {
      console.error(new Error("removing a mail account failed", { cause }))
    } finally {
      setRunning(false)
    }
  }

  return (
    <>
      <header className="bg-bar px-4 pt-4 pb-4 text-bar-foreground">
        <h1 className="text-2xl font-semibold">{SETTINGS_COPY.title}</h1>
      </header>
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
        <h2 className="text-base font-semibold">{SETTINGS_COPY.accountsTitle(accounts.length)}</h2>
        <Button asChild variant="outline" className="h-11 bg-background">
          <a href={appPath(CONNECT_PATH)}>
            <Plus />
            {SETTINGS_COPY.addAccount}
          </a>
        </Button>
      </div>
      {accounts.length > 0 && (
        <main className="px-3 pb-4">
          <Card className="py-0">
            <CardContent className="px-4">
              {accounts.map((account, i) => (
                <div key={account.id}>
                  {i > 0 && <Separator />}
                  <AccountRow account={account} tone={accountTone(i)} onRemove={() => setAsking(account)} />
                </div>
              ))}
            </CardContent>
          </Card>
        </main>
      )}
      <AlertsRow device={alerts} />
      <RemoveDrawer
        account={asking}
        running={running}
        onClose={() => setAsking(undefined)}
        onConfirm={(account) => void remove(account)}
      />
    </>
  )
}
