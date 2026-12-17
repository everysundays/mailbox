import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Check, MailX } from 'lucide-react'
import { DAY, SENDERS, WAY } from './data'

function Row({ s, mark }: { s: (typeof SENDERS)[number]; mark?: string }) {
  const none = s.boxes.every((b) => b.way === 'none')
  const done = s.boxes.every((b) => b.done)
  return (
    <div className="py-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{s.from} <span className="font-normal text-muted-foreground">· {s.n} ฉบับ</span></p>
          <p className="text-xs text-muted-foreground">{s.kind} · ส่งเข้า {s.boxes.length} บัญชี</p>
        </div>
        {done ? <Badge variant="secondary"><Check />เลิกรับแล้ว</Badge>
          : none ? <span className="text-xs text-muted-foreground">เลิกรับเองไม่ได้</span>
          : <Button variant="outline" className="h-11" data-mark={mark}><MailX />เลิกรับ</Button>}
      </div>
      <ToggleGroup type="single" variant="outline" spacing={0} value={done || !none ? 'ลบเสมอ' : ''} className="mt-2 w-full">
        {['เก็บเสมอ', 'ให้ดู', 'ลบเสมอ'].map((r) => <ToggleGroupItem key={r} value={r} className="h-11 flex-1">{r}</ToggleGroupItem>)}
      </ToggleGroup>
    </div>
  )
}

function List({ dim }: { dim?: boolean }) {
  return (
    <div className={'min-h-dvh bg-muted/40 ' + (dim ? '' : '')}>
      <header className="px-4 pt-4">
        <div className="flex items-baseline justify-between"><h1 className="text-2xl font-semibold">คน 0</h1><span className="text-sm text-muted-foreground">{DAY}</span></div>
      </header>
      <h2 className="px-4 pt-5 pb-2 font-semibold" data-mark={dim ? undefined : '1'}>ผู้ส่งใหม่ 3</h2>
      <Card className="mx-3 py-1"><CardContent className="px-4">
        {SENDERS.map((s, i) => <div key={s.id}>{i > 0 && <Separator />}<Row s={s} mark={dim ? undefined : i === 0 ? '2' : undefined} /></div>)}
      </CardContent></Card>
    </div>
  )
}

function Sheet() {
  const s = SENDERS[0]
  return (
    <div className="relative min-h-dvh">
      <List dim />
      <div className="fixed inset-0 bg-black/40" />
      <div className="fixed inset-x-0 bottom-0 rounded-t-2xl bg-background px-4 pt-3 pb-5" data-mark="3">
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-muted" />
        <p className="text-lg font-semibold">เลิกรับ {s.from}</p>
        <p className="text-sm text-muted-foreground">ส่งเข้า {s.boxes.length} บัญชี เลือกบัญชีที่จะเลิกรับ</p>
        <div className="mt-3 space-y-1" data-mark="4">
          {s.boxes.map((b) => (
            <label key={b.box} className="flex h-12 items-center gap-3">
              <Checkbox defaultChecked className="size-5" />
              <span className="flex-1">{b.box}</span>
              <span className="text-xs text-muted-foreground">{WAY[b.way]}</span>
            </label>
          ))}
        </div>
        <label className="mt-2 flex h-12 items-center gap-3 border-t pt-2" data-mark="5"><Checkbox defaultChecked className="size-5" /><span>ลบเสมอ เมลที่ยังส่งมา</span></label>
        <Button className="mt-3 h-12 w-full text-base">เลิกรับ 3 บัญชี</Button>
      </div>
    </div>
  )
}

function Done() {
  const s = SENDERS[0]
  return (
    <div className="min-h-dvh bg-muted/40">
      <List dim />
      <div className="fixed inset-x-3 bottom-4 rounded-xl border bg-background p-4 shadow-lg" data-mark="6">
        <p className="font-medium">เลิกรับ {s.from} แล้ว 2 บัญชี</p>
        <p className="text-sm text-muted-foreground">งานออกแบบ: ส่งเมลเลิกรับแล้ว รอผู้ส่งยืนยัน · ลบเสมอเปิดอยู่</p>
      </div>
    </div>
  )
}

export const SCREENS = [{ id: 'list', Screen: () => <List /> }, { id: 'sheet', Screen: Sheet }, { id: 'done', Screen: Done }]
