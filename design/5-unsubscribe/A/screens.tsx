import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Check, ShieldCheck } from 'lucide-react'
import { ARCHIVE, DAY, SENDERS, WAY } from './data'

const RULES = ['เก็บเสมอ', 'ให้ดู', 'เลิกรับ + ลบเสมอ']

function Row({ s, mark }: { s: (typeof SENDERS)[number]; mark?: string }) {
  const none = s.boxes.every((b) => b.way === 'none')
  const done = s.boxes.every((b) => b.done)
  return (
    <div className="py-3">
      <p className="font-medium">{s.from} <span className="font-normal text-muted-foreground">· {s.n} ฉบับ · {s.kind}</span></p>
      <div className="mt-2 flex flex-wrap gap-1.5" data-mark={mark}>
        {s.boxes.map((b) => (
          <Badge key={b.box} variant={b.done ? 'secondary' : 'outline'} className="h-7">
            {b.done && <Check />}{b.box} · {b.done ? 'เลิกรับแล้ว' : WAY[b.way]}
          </Badge>
        ))}
      </div>
      {done ? null : (
        <ToggleGroup type="single" variant="outline" spacing={0} value={none ? '' : 'เลิกรับ + ลบเสมอ'} className="mt-2 w-full">
          {(none ? ['เก็บเสมอ', 'ให้ดู', 'ลบเสมอ'] : RULES).map((r) => <ToggleGroupItem key={r} value={r} className="h-11 flex-1 px-1 text-xs">{r}</ToggleGroupItem>)}
        </ToggleGroup>
      )}
    </div>
  )
}

function Home() {
  return (
    <div className="min-h-dvh bg-muted/40">
      <header className="px-4 pt-4">
        <div className="flex items-baseline justify-between"><h1 className="text-2xl font-semibold">คน 0</h1><span className="text-sm text-muted-foreground">{DAY}</span></div>
      </header>
      <div className="flex items-baseline justify-between px-4 pt-5 pb-2" data-mark="1">
        <h2 className="font-semibold">ผู้ส่งใหม่ 3</h2>
        <span className="text-xs text-muted-foreground">แต่ละบัญชีสมัครไว้ไม่เหมือนกัน</span>
      </div>
      <Card className="mx-3 py-1"><CardContent className="px-4">
        {SENDERS.map((s, i) => <div key={s.id}>{i > 0 && <Separator />}<Row s={s} mark={i === 0 ? '2' : i === 1 ? '3' : '4'} /></div>)}
      </CardContent></Card>
      <footer className="sticky bottom-0 mt-4 border-t bg-background px-4 pt-3 pb-4" data-mark="5">
        <p className="mb-2 text-sm text-muted-foreground">เลิกรับ 2 บัญชีทันที · ส่งเมลเลิกรับ 1 · ลบเสมอ 2 ผู้ส่ง</p>
        <Button className="h-12 w-full text-base">ใช้ตามนี้ และจำไว้</Button>
      </footer>
    </div>
  )
}

function Archive() {
  return (
    <div className="min-h-dvh bg-muted/40 pb-4">
      <header className="px-4 pt-4"><h1 className="text-2xl font-semibold">ล้าง archive</h1><p className="mt-1 text-sm text-muted-foreground">3,340 ฉบับ · เรียงผู้ส่งตามจำนวน</p></header>
      <div className="mx-3 mt-3 flex items-start gap-2 rounded-lg border bg-background p-3 text-sm">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" /><span>กันไว้ไม่ลบไม่เลิกรับ: ใบเสร็จ ภาษี โอนเงิน ธนาคาร หน่วยราชการ และคนที่เคยตอบ</span>
      </div>
      <Card className="mx-3 mt-3 py-1"><CardContent className="px-4">
        {ARCHIVE.map((s, i) => (
          <div key={s.id}>{i > 0 && <Separator />}
            <div className="py-3">
              <div className="flex items-baseline justify-between"><p className="font-medium">{s.from}</p><p className="text-xl font-semibold tabular-nums">{s.n}</p></div>
              <p className="text-xs text-muted-foreground" data-mark={i === 0 ? '6' : undefined}>{s.kind} · เลิกรับได้ {s.can} รายการ ใน {s.boxes} บัญชี</p>
              <div className="mt-2 flex gap-2" data-mark={i === 0 ? '7' : undefined}>
                <Button className="h-11 flex-1">เลิกรับ + ลบ {s.n}</Button>
                <Button variant="outline" className="h-11">ดูก่อน</Button>
              </div>
            </div>
          </div>
        ))}
      </CardContent></Card>
    </div>
  )
}

export const SCREENS = [{ id: 'home', Screen: Home }, { id: 'archive', Screen: Archive }]
