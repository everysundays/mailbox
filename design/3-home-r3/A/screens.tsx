import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Check, ExternalLink, Search, ShieldCheck } from 'lucide-react'
import { ARCHIVE, AUTO_TODAY, BOXES, DAY, FILED, LOOK, NEW_SENDERS, PEOPLE, RULES } from './data'

function Top({ title, mark }: { title: string; mark?: string }) {
  return (
    <header className="px-4 pt-4" data-mark={mark}>
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <span className="text-sm text-muted-foreground">{DAY}</span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">ใช้อยู่ {BOXES.live} กล่อง · เงียบ {BOXES.quiet} · {BOXES.off.box} {BOXES.off.why} <a className="underline underline-offset-4">ล็อกอิน</a></p>
    </header>
  )
}

const H = ({ t, note, mark }: { t: string; note?: string; mark?: string }) => (
  <div className="flex items-baseline justify-between px-1 pt-5 pb-2" data-mark={mark}>
    <h2 className="text-base font-semibold">{t}</h2>
    {note && <span className="text-xs text-muted-foreground">{note}</span>}
  </div>
)

function Person({ p, mark }: { p: (typeof PEOPLE)[number]; mark?: string }) {
  return (
    <Card className="gap-3 py-4">
      <CardContent className="space-y-2 px-4">
        <div className="flex items-baseline justify-between">
          <span className="font-semibold">{p.from} <span className="font-normal text-muted-foreground">· {p.who} · {p.box}</span></span>
          {p.due && <span className="text-xs font-medium">{p.due}</span>}
        </div>
        <p>{p.ask}</p>
        <Textarea defaultValue={p.draft} rows={2} className="min-h-0 text-sm" data-mark={mark} />
        <div className="flex gap-2">
          <Button className="h-11 flex-1">ส่งร่างนี้</Button>
          <Button variant="outline" className="h-11">ไว้ทีหลัง</Button>
          <Button variant="ghost" size="icon" className="size-11" aria-label="ดูใน Gmail"><ExternalLink /></Button>
        </div>
      </CardContent>
    </Card>
  )
}

function Filed({ mark }: { mark?: string }) {
  return (
    <Card className="py-3" data-mark={mark}><CardContent className="space-y-2 px-4 text-sm">
      {LOOK.map((l) => <div key={l.id} className="flex items-center justify-between"><span><span className="text-muted-foreground">{l.from} · </span>{l.fact}</span><Badge>ต้องดู</Badge></div>)}
      <Separator />
      <div className="flex items-center justify-between text-muted-foreground">
        <span>จัดเก็บเอกสารการเงินแล้ว {FILED.money} ฉบับ · ค้นหาได้</span>
        <Search className="size-4" />
      </div>
      <p className="text-xs text-muted-foreground">{FILED.note}</p>
    </CardContent></Card>
  )
}

function Senders({ mark }: { mark?: string }) {
  return (
    <Card className="py-1"><CardContent className="px-4">
      {NEW_SENDERS.map((s, i) => (
        <div key={s.id}>{i > 0 && <Separator />}
          <div className="py-3">
            <p className="font-medium">{s.from} <span className="font-normal text-muted-foreground">· {s.n} ฉบับ · {s.kind}</span></p>
            <p className="truncate text-sm text-muted-foreground">{s.last}</p>
            <ToggleGroup type="single" variant="outline" spacing={0} value={s.rule ?? ''} className="mt-2 w-full" data-mark={i === 2 ? mark : undefined}>
              {RULES.map((r) => <ToggleGroupItem key={r.v} value={r.v} className="h-11 flex-1">{r.t}</ToggleGroupItem>)}
            </ToggleGroup>
          </div>
        </div>
      ))}
    </CardContent></Card>
  )
}

function Home() {
  return (
    <div className="min-h-dvh bg-muted/40">
      <Top title={`คน ${PEOPLE.length}`} mark="1" />
      <main className="px-3 pb-4">
        <div className="mt-3 space-y-3">{PEOPLE.map((p, i) => <Person key={p.id} p={p} mark={i === 0 ? '2' : undefined} />)}</div>
        <H t="เอกสารการเงิน" note="สรุปและจัดเก็บให้" />
        <Filed mark="3" />
        <H t="ผู้ส่งใหม่ 3" note={`ผู้ส่งที่จำไว้ จัดให้เองแล้ว ${AUTO_TODAY} ฉบับ`} mark="4" />
        <Senders mark="5" />
      </main>
      <footer className="sticky bottom-0 border-t bg-background px-4 pt-3 pb-4">
        <Button className="h-12 w-full text-base">ใช้ตามนี้ และจำไว้</Button>
      </footer>
    </div>
  )
}

function Empty() {
  return (
    <div className="min-h-dvh bg-muted/40">
      <Top title="ไม่มีเมลจากคน" mark="6" />
      <main className="space-y-3 px-3 pt-4">
        <Card className="py-4"><CardContent className="flex items-center gap-3 px-4">
          <Check className="size-6" />
          <div className="text-sm">
            <p className="font-medium">จัดให้เองแล้ว {AUTO_TODAY} ฉบับ จากผู้ส่งที่จำไว้</p>
            <p className="text-muted-foreground">ลบ 31 · เก็บ 7 · ไม่มีผู้ส่งใหม่</p>
          </div>
        </CardContent></Card>
        <Filed />
        <Card className="py-4" data-mark="7"><CardContent className="flex items-center justify-between px-4">
          <div className="text-sm"><p className="font-medium">ล้าง archive</p><p className="text-muted-foreground">ยังเหลือ {ARCHIVE.total.toLocaleString()} ฉบับ</p></div>
          <Button variant="outline" className="h-11">เริ่มล้าง</Button>
        </CardContent></Card>
      </main>
    </div>
  )
}

function Archive() {
  return (
    <div className="min-h-dvh bg-muted/40 pb-4">
      <header className="px-4 pt-4" data-mark="8">
        <h1 className="text-2xl font-semibold">ล้าง archive</h1>
        <p className="mt-1 text-sm text-muted-foreground">{ARCHIVE.total.toLocaleString()} ฉบับ · เรียงผู้ส่งตามจำนวน</p>
      </header>
      <div className="mx-3 mt-3 flex items-start gap-2 rounded-lg border bg-background p-3 text-sm" data-mark="9">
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
            <div className="py-3">
              <div className="flex items-baseline justify-between">
                <p className="font-medium">{s.from}</p>
                <p className="text-xl font-semibold tabular-nums">{s.n}</p>
              </div>
              <p className="text-xs text-muted-foreground">{s.kind} · ยังไม่อ่าน {s.unread}{s.keep ? ` · กันไว้ ${s.keep}` : ''}</p>
              <div className="mt-2 flex gap-2" data-mark={i === 0 ? '10' : undefined}>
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

export const SCREENS = [
  { id: 'home', Screen: Home },
  { id: 'empty', Screen: Empty },
  { id: 'archive', Screen: Archive },
]
