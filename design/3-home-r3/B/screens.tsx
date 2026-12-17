import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { ArrowLeft, ArrowRight, ArrowUp, Check, ExternalLink, Search, ShieldCheck } from 'lucide-react'
import { ARCHIVE, AUTO_TODAY, BOXES, DAY, FILED, LOOK, NEW_SENDERS, PEOPLE } from './data'

const LEFT = PEOPLE.length + NEW_SENDERS.length

function Top({ title, value, mark }: { title: string; value: number; mark?: string }) {
  return (
    <header className="space-y-2 px-4 pt-4" data-mark={mark}>
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <span className="text-sm text-muted-foreground">{DAY}</span>
      </div>
      <Progress value={value} />
      <p className="text-xs text-muted-foreground">ใช้อยู่ {BOXES.live} กล่อง · {BOXES.off.box} {BOXES.off.why}</p>
    </header>
  )
}

function Stack({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative mx-4 mt-4">
      <div className="absolute inset-x-4 -bottom-3 h-full rounded-xl border bg-card" />
      <div className="absolute inset-x-2 -bottom-1.5 h-full rounded-xl border bg-card" />
      <div className="relative">{children}</div>
    </div>
  )
}

function Thumb({ l, u, r, mark }: { l: string; u: string; r: string; mark?: string }) {
  return (
    <div className="fixed inset-x-0 bottom-0 grid grid-cols-3 gap-2 border-t bg-background px-4 pt-3 pb-5" data-mark={mark}>
      <Button variant="outline" className="h-16 flex-col gap-0"><ArrowLeft /> {l}</Button>
      <Button variant="outline" className="h-16 flex-col gap-0"><ArrowUp /> {u}</Button>
      <Button className="h-16 flex-col gap-0"><ArrowRight /> {r}</Button>
    </div>
  )
}

function PersonCard() {
  const p = PEOPLE[0]
  return (
    <div className="min-h-dvh pb-32">
      <Top title={`เหลือ ${LEFT} เรื่อง`} value={0} mark="1" />
      <Stack>
        <Card className="gap-3 py-5" data-mark="2">
          <CardContent className="space-y-3 px-5">
            <div className="flex items-center justify-between"><Badge variant="outline">คน 1/{PEOPLE.length}</Badge><span className="text-sm font-medium">{p.due}</span></div>
            <p className="text-xl font-semibold">{p.from} <span className="font-normal text-muted-foreground">· {p.who} · {p.box}</span></p>
            <p className="text-lg">{p.ask}</p>
            <Separator />
            <p className="text-xs text-muted-foreground">AI ร่างคำตอบ · แตะเพื่อแก้ไข</p>
            <Textarea defaultValue={p.draft} rows={2} />
            <a className="inline-flex items-center gap-1 text-sm text-muted-foreground underline underline-offset-4">ดูใน Gmail <ExternalLink className="size-3" /></a>
          </CardContent>
        </Card>
      </Stack>
      <p className="mx-4 mt-6 text-xs text-muted-foreground" data-mark="3">ถัดไป: คุณต้น แล้วผู้ส่งใหม่ {NEW_SENDERS.length} ราย · เอกสารการเงิน {FILED.money} ฉบับเก็บให้แล้ว</p>
      <Thumb l="ไว้ทีหลัง" u="แก้ร่าง" r="ส่งร่างนี้" />
    </div>
  )
}

function Empty() {
  return (
    <div className="min-h-dvh pb-8">
      <Top title="ไม่มีเรื่องให้ตัดสิน" value={100} mark="4" />
      <div className="mx-4 mt-6 space-y-4">
        <div className="flex flex-col items-center gap-2 py-6 text-center">
          <Check className="size-10" />
          <p className="text-lg font-semibold">ไม่มีเมลจากคน</p>
          <p className="text-sm text-muted-foreground">จัดให้เองแล้ว {AUTO_TODAY} ฉบับ จากผู้ส่งที่จำไว้</p>
        </div>
        <Card className="py-3"><CardContent className="space-y-2 px-5 text-sm">
          {LOOK.map((l) => <div key={l.id} className="flex items-center justify-between"><span><span className="text-muted-foreground">{l.from} · </span>{l.fact}</span><Badge>ต้องดู</Badge></div>)}
          <Separator />
          <div className="flex items-center justify-between text-muted-foreground"><span>จัดเก็บเอกสารการเงินแล้ว {FILED.money} ฉบับ · ค้นหาได้</span><Search className="size-4" /></div>
        </CardContent></Card>
        <Button variant="outline" className="h-14 w-full justify-between text-base" data-mark="5">
          <span>ล้าง archive</span><span className="text-muted-foreground">{ARCHIVE.total.toLocaleString()} ฉบับ</span>
        </Button>
      </div>
    </div>
  )
}

function ArchiveCard() {
  const s = ARCHIVE.senders[2]
  return (
    <div className="min-h-dvh pb-32">
      <header className="space-y-2 px-4 pt-4" data-mark="6">
        <div className="flex items-baseline justify-between">
          <h1 className="text-2xl font-semibold">ล้าง archive</h1>
          <span className="text-sm text-muted-foreground">ผู้ส่ง 3/{ARCHIVE.senders.length}</span>
        </div>
        <Progress value={40} />
        <p className="text-xs text-muted-foreground">{ARCHIVE.total.toLocaleString()} ฉบับ · ผู้ส่งที่มีมากสุดมาก่อน</p>
      </header>
      <Stack>
        <Card className="gap-3 py-6" data-mark="7">
          <CardContent className="space-y-3 px-5">
            <Badge variant="outline">{s.kind}</Badge>
            <p className="text-xl font-semibold">{s.from}</p>
            <p className="text-6xl font-semibold tabular-nums">{s.n}<span className="ml-2 text-lg font-normal text-muted-foreground">ฉบับ</span></p>
            <p className="text-sm text-muted-foreground">ยังไม่อ่าน {s.unread} · ไม่เคยตอบ</p>
          </CardContent>
        </Card>
      </Stack>
      <div className="mx-4 mt-6 flex items-start gap-2 pr-3 text-sm" data-mark="8">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        <span>กันไว้ไม่ลบ: {ARCHIVE.guard} · ทั้ง archive กันไว้ {ARCHIVE.guarded} ฉบับ</span>
      </div>
      <p className="mx-4 mt-3 text-sm text-muted-foreground">ลบแล้ว 830 ฉบับ จาก 2 ผู้ส่ง · ย้อนได้ 30 วัน</p>
      <Thumb l={`ลบ ${s.n} + ลบเสมอ`} u="ดูก่อน" r="เก็บไว้" mark="9" />
    </div>
  )
}

export const SCREENS = [
  { id: 'person', Screen: PersonCard },
  { id: 'empty', Screen: Empty },
  { id: 'archive', Screen: ArchiveCard },
]
