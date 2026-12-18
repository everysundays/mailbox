import { Link, useLocation } from "@tanstack/react-router"
import { BrushCleaning, Mail, Settings } from "lucide-react"
import { FINANCE_PATH } from "@/finance/paths"
import { NAV_COPY } from "@/nav/copy"
import { CLEAR_PATH, MAIL_PATH, SETTINGS_PATH } from "@/nav/paths"

function under(pathname: string, path: string) {
  return pathname === path || pathname.startsWith(`${path}/`)
}

const TABS = [
  { to: MAIL_PATH, label: NAV_COPY.mail, Icon: Mail, owns: (p: string) => p === MAIL_PATH },
  {
    to: CLEAR_PATH,
    label: NAV_COPY.clear,
    Icon: BrushCleaning,
    owns: (p: string) => under(p, CLEAR_PATH) || under(p, FINANCE_PATH),
  },
  { to: SETTINGS_PATH, label: NAV_COPY.settings, Icon: Settings, owns: (p: string) => under(p, SETTINGS_PATH) },
] as const

export function TabBar() {
  const { pathname } = useLocation()
  return (
    <nav
      aria-label={NAV_COPY.label}
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-background pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="grid h-(--tab-bar-height) grid-cols-3">
        {TABS.map(({ to, label, Icon, owns }) => {
          const active = owns(pathname)
          return (
            <li key={to}>
              <Link
                to={to}
                activeOptions={{ exact: true, includeSearch: false }}
                aria-current={active ? "page" : undefined}
                data-status={active ? "active" : undefined}
                className="flex h-full min-h-11 flex-col items-center justify-center gap-0.5 text-xs text-muted-foreground data-[status=active]:font-semibold data-[status=active]:text-foreground"
              >
                <Icon className="size-5" aria-hidden />
                <span>{label}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
