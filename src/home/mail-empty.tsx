import { Inbox } from "lucide-react"
import { appPath } from "@/base-path"
import { Button } from "@/components/ui/button"
import { COPY } from "@/home/copy"
import { SETTINGS_PATH } from "@/nav/paths"

export function MailEmpty() {
  return (
    <div className="relative min-h-dvh bg-muted/40">
      <header className="bg-bar px-4 pt-4 pb-4 text-bar-foreground">
        <h1 className="text-2xl font-semibold">{COPY.mailTitle}</h1>
      </header>
      <main
        className="absolute inset-x-0 top-2/5 flex -translate-y-2/5 flex-col items-center gap-3 px-8 text-center"
        data-testid="mail-empty"
      >
        <Inbox className="size-10 text-muted-foreground" aria-hidden />
        <h2 className="text-base font-medium">{COPY.noAccountsTitle}</h2>
        <p className="text-sm text-muted-foreground">{COPY.noAccountsNote}</p>
        <Button asChild className="h-11 px-6">
          <a href={appPath(SETTINGS_PATH)}>{COPY.goToSettings}</a>
        </Button>
      </main>
    </div>
  )
}
