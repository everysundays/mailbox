import { BrushCleaning, Mail, Settings } from 'lucide-react'
type Tab = 'mail' | 'clear' | 'settings'
const TABS = [
  { id: 'mail', label: 'เมล', Icon: Mail },
  { id: 'clear', label: 'เคลียร์', Icon: BrushCleaning },
  { id: 'settings', label: 'ตั้งค่า', Icon: Settings },
] as const
export function TabBar({ active, mark }: { active: Tab; mark?: string }) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-background" data-mark={mark}>
      <ul className="grid h-16 grid-cols-3">
        {TABS.map(({ id, label, Icon }) => (
          <li key={id} className={'flex flex-col items-center justify-center gap-0.5 text-xs ' + (id === active ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
            <Icon className="size-5" /><span>{label}</span>
          </li>
        ))}
      </ul>
    </nav>
  )
}
export function Page({ children, tab, mark }: { children: React.ReactNode; tab: Tab; mark?: string }) {
  return <div className="min-h-dvh bg-muted/40 pb-20">{children}<TabBar active={tab} mark={mark} /></div>
}
