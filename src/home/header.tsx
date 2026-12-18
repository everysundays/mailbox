import { appPath } from "@/base-path"
import { COPY } from "@/home/copy"
import { countAccounts } from "@/home/format"
import type { Account } from "@/mail/source"

const CONNECT_PATH = "/api/accounts/connect"

export function HomeHeader({ title, day, accounts }: { title: string; day: string; accounts: Array<Account> }) {
  const { live, quiet, needsLogin } = countAccounts(accounts)
  return (
    <header className="px-4 pt-4">
      <div className="flex items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <span className="shrink-0 text-sm text-muted-foreground">{day}</span>
      </div>
      <p className="mt-1 text-xs break-all text-muted-foreground" data-testid="accounts-line">
        {COPY.accountsLine(live, quiet)}
        {needsLogin.map((a) => (
          <span key={a.address}>
            {" · "}
            {a.address} {a.reason}{" "}
            <a className="inline-flex min-h-11 items-center underline underline-offset-4" href={a.loginUrl}>
              {COPY.login}
            </a>
          </span>
        ))}
      </p>
      <a
        className="mt-1 inline-flex min-h-11 items-center text-sm underline underline-offset-4"
        href={appPath(CONNECT_PATH)}
      >
        {COPY.addAccount}
      </a>
    </header>
  )
}

export function SectionHeading({ title, note }: { title: string; note?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 px-1 pt-5 pb-2">
      <h2 className="text-base font-semibold">{title}</h2>
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </div>
  )
}
