import { Link } from "@tanstack/react-router"
import { Archive, House, Wallet } from "lucide-react"
import { FINANCE_PATH, HOME_PATH } from "@/finance/paths"
import { ARCHIVE_PATH } from "@/home/empty-day"
import { NAV_COPY } from "@/nav/copy"

const TABS = [
  { to: HOME_PATH, label: NAV_COPY.home, Icon: House, exact: true },
  { to: ARCHIVE_PATH, label: NAV_COPY.archive, Icon: Archive, exact: false },
  { to: FINANCE_PATH, label: NAV_COPY.finance, Icon: Wallet, exact: false },
] as const

export function TabBar() {
  return (
    <nav
      aria-label={NAV_COPY.label}
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-background pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="grid h-(--tab-bar-height) grid-cols-3">
        {TABS.map(({ to, label, Icon, exact }) => (
          <li key={to}>
            <Link
              to={to}
              activeOptions={{ exact }}
              className="flex h-full min-h-11 flex-col items-center justify-center gap-0.5 text-xs text-muted-foreground data-[status=active]:font-semibold data-[status=active]:text-foreground"
            >
              <Icon className="size-5" aria-hidden />
              <span>{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
