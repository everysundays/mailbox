import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Check, ShieldCheck } from 'lucide-react'
import { ARCHIVE, BOX_OF } from './data'

function Archive() {
  return (
    <div className="min-h-dvh bg-muted/40 pb-4">
      <header className="px-4 pt-4">
        <h1 className="text-2xl font-semibold">ล้าง archive</h1>
        <p className="mt-1 text-sm text-muted-foreground">{ARCHIVE.total.toLocaleString()} ฉบับ · เรียงผู้ส่งตามจำนวน</p>
      </header>
      <div className="mx-3 mt-3 flex items-start gap-2 rounded-lg border bg-background p-3 text-sm">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        <span>กันไว้ไม่ลบ: {ARCHIVE.guard} · กันแล้ว {ARCHIVE.guarded} ฉบับ</span>
      </div>
      <Card className="mx-3 mt-3 py-1"><CardContent className="px-4">
        <div className="flex items-center justify-between py-3 text-sm text-muted-foreground">
          <span><Check className="mr-1 inline size-4" />ลบ {ARCHIVE.done.from} {ARCHIVE.done.n} ฉบับ + ลบเสมอ</span>
          <Button variant="ghost" className="h-11">ย้อน</Button>
        </div>
        {ARCHIVE.senders.slice(1).map((s, i) => (
          <div key={s.id}><Separator />
            <div className="py-4">
              <p className="font-medium">{s.from}</p>
              <p className="text-5xl font-semibold tabular-nums" data-mark={i === 0 ? '1' : undefined}>{s.n}<span className="ml-2 text-base font-normal text-muted-foreground">ฉบับ</span></p>
              <p className="mt-1 text-xs text-muted-foreground">{s.kind} · ยังไม่อ่าน {s.unread}{s.keep ? ` · กันไว้ ${s.keep}` : ''}</p>
              <p className="text-xs break-all text-muted-foreground" data-mark={i === 0 ? '2' : undefined}>{BOX_OF[s.id]}</p>
              <div className="mt-3 flex gap-2">
                <Button className="h-11 flex-1">ลบ {s.n - s.keep} + ลบเสมอ</Button>
                <Button variant="outline" className="h-11">ดูก่อน</Button>
                <Button variant="ghost" className="h-11">ข้าม</Button>
              </div>
            </div>
          </div>
        ))}
      </CardContent></Card>
    </div>
  )
}

export const SCREENS = [{ id: 'archive', Screen: Archive }]
