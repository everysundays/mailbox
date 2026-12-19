import type { CSSProperties, ReactNode } from 'react'
import { Brush, ExternalLink, Mail, Plus, Settings } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'

export const ACCOUNTS = [
  { address: 'design@example.com', live: false },
  { address: 'work@example.com', live: true },
  { address: 'me@example.com', live: false },
  { address: 'studio@example.com', live: false },
]

export const PEOPLE = [
  { from: 'ร้านเฟอร์นิเจอร์', account: 'me@example.com', box: 2, raw: 'เรียน ท่านลูกค้า ทางร้านขอแจ้งให้ทราบถึงเหตุการณ์ข้อมูลบางส่วน', sum: 'ข้อมูลลูกค้าบางส่วนหลุด ขอให้เปลี่ยนรหัสผ่านบัญชีร้าน ไม่ต้องตอบกลับ' },
  { from: 'สถาบันอบรม', account: 'studio@example.com', box: 3, raw: 'สวัสดีค่ะ หลังจากที่คุณเข้าร่วมหลักสูตรของเราเมื่อเดือนก่อน', sum: 'ขอให้กรอกแบบประเมินหลังจบคอร์ส และชวนสมัครรอบถัดไปภายใน 25 ธ.ค.' },
  { from: 'คุณนัท', account: 'work@example.com', box: 1, raw: '- - - - - - - ส่งต่อจากอีเมลเดิม เรียนคุณผู้รับ ตามที่คุยกันไว้', sum: 'ขอใบเสนอราคางานออกแบบแอปก่อนวันศุกร์ และถามว่านัดคุยวันพฤหัสได้ไหม' },
]

export function Mark({ n, children, className }: { n: number; children: ReactNode; className?: string }) {
  return (
    <div className={'relative rounded-lg outline-3 outline-offset-4 outline-[#f97316] ' + (className ?? '')}>
      <span className="absolute -top-5 -right-3 z-20 flex size-6 items-center justify-center rounded-full bg-[#f97316] text-xs font-bold text-white">{n}</span>
      {children}
    </div>
  )
}

function BarMark({ className }: { className: string }) {
  return (
    <div className={'pointer-events-none fixed inset-x-1 z-30 flex items-center justify-center outline-3 -outline-offset-3 outline-[#f97316] ' + className}>
      <span className="flex size-6 items-center justify-center rounded-full bg-[#f97316] text-xs font-bold text-white">2</span>
    </div>
  )
}

export function Screen({ tab, children, header, apply, style }: { tab: 'mail' | 'settings'; children: ReactNode; header: ReactNode; apply?: ReactNode; style?: CSSProperties }) {
  const tabs = [
    { id: 'mail', label: 'เมล', Icon: Mail },
    { id: 'clear', label: 'เคลียร์', Icon: Brush },
    { id: 'settings', label: 'ตั้งค่า', Icon: Settings },
  ]
  return (
    <div className="h-dvh overflow-hidden bg-[#fcfcfc] text-foreground" style={style}>
      <div className="flex h-9 items-center justify-between bg-[var(--bar)] px-6 text-sm font-semibold text-[var(--bar-fg)]"><span>21:58</span><span>▂▄▆ 100</span></div>
      {tab === 'mail' && <BarMark className="top-0 h-9" />}
      {header}
      <main className="space-y-3 px-3 pt-3">{children}</main>
      <div className="fixed inset-x-0 bottom-0 z-10">
        {apply && <div className="border-t bg-background p-4">{apply}</div>}
        <nav className="flex border-t bg-[var(--bar)]">
          {tabs.map(({ id, label, Icon }) => (
            <div key={id} className={'flex h-14 flex-1 flex-col items-center justify-center text-xs ' + (id === tab ? 'font-semibold text-[var(--bar-on)]' : 'text-[var(--bar-off)]')}>
              <Icon className="size-5" />
              {label}
            </div>
          ))}
        </nav>
        <div className="flex h-6 items-center justify-center bg-[var(--bar)]"><span className="h-1 w-32 rounded-full bg-[var(--bar-fg)]" /></div>
        {tab === 'mail' && <BarMark className="bottom-0 h-6" />}
      </div>
    </div>
  )
}

export function Header({ title, line }: { title: string; line?: ReactNode }) {
  return (
    <header className="px-4 pt-4">
      <div className="flex items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {line && <span className="text-sm text-muted-foreground">ส. 19 ธ.ค.</span>}
      </div>
      {line && <p className="mt-1 text-xs text-muted-foreground">{line}</p>}
    </header>
  )
}

export function Actions({ primary, send }: { primary?: ReactNode; send: string }) {
  return (
    <div className="flex gap-2">
      {primary ?? <Button className="h-11 flex-1">{send}</Button>}
      <Button variant="outline" className="h-11">ไว้ทีหลัง</Button>
      <Button variant="ghost" size="icon" className="size-11" aria-label="ดูใน Gmail">
        <ExternalLink />
      </Button>
    </div>
  )
}

export function Reply() {
  return (
    <>
      <Textarea rows={2} placeholder="พิมพ์แค่ใจความ" className="min-h-0 text-sm" />
      <p className="h-9 rounded-md bg-muted px-3 py-2 text-sm" />
    </>
  )
}

export function AddAccount() {
  return (
    <Button variant="outline" className="h-11">
      <Plus />
      เพิ่มบัญชีเมล
    </Button>
  )
}

export function Box({ children }: { children: ReactNode }) {
  return (
    <Card className="gap-3 py-4">
      <CardContent className="min-w-0 space-y-2 px-4">{children}</CardContent>
    </Card>
  )
}
