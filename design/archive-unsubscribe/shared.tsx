import { BrushCleaning, Mail, Settings, ShieldCheck } from 'lucide-react'
const TABS = [
  { id: 'mail', label: 'เมล', Icon: Mail },
  { id: 'clear', label: 'เคลียร์', Icon: BrushCleaning },
  { id: 'settings', label: 'ตั้งค่า', Icon: Settings },
] as const
export function Page({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-muted/40 pb-20">
      <header className="px-4 pt-4">
        <h1 className="text-2xl font-semibold">ล้าง archive</h1>
        <p className="mt-1 text-sm text-muted-foreground">1,240 ฉบับ · เรียงผู้ส่งตามจำนวน</p>
      </header>
      <div className="mx-3 mt-3 flex items-start gap-2 rounded-lg border bg-background p-3 text-sm">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        <span>กันไว้ไม่ลบ: ใบเสร็จ ภาษี โอนเงิน ธนาคาร หน่วยราชการ และคนที่เคยตอบ · กันแล้ว 592 ฉบับ</span>
      </div>
      {children}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-background">
        <ul className="grid h-16 grid-cols-3">
          {TABS.map(({ id, label, Icon }) => (
            <li key={id} className={'flex flex-col items-center justify-center gap-0.5 text-xs ' + (id === 'clear' ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
              <Icon className="size-5" /><span>{label}</span>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
