import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { ArrowLeft, ArrowRight, ArrowUp, ExternalLink, Undo2 } from 'lucide-react'
import { DAY, FACTS, OFF, PEOPLE, SENDERS } from './data'

const DECISIONS = PEOPLE.length + SENDERS.length

function Top({ left, busy }: { left: number; busy?: boolean }) {
  return (
    <header className="space-y-2 px-4 pt-4" data-mark="1">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">{busy ? 'กำลังดึงเมล…' : `เหลือ ${left} เรื่อง`}</h1>
        <span className="text-sm text-muted-foreground">{DAY}</span>
      </div>
      <Progress value={busy ? 0 : ((DECISIONS - left) / DECISIONS) * 100} />
      <p className="text-xs text-muted-foreground">
        {busy ? <span className="inline-flex items-center gap-1"><Spinner className="size-3" /> 3/5 กล่อง</span> : <>เมลใหม่ 23 ฉบับ · {OFF.box} ต่อไม่ได้: {OFF.why}</>}
      </p>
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
      <Top left={DECISIONS} />
      <Stack>
        <Card className="gap-3 py-5" data-mark="2">
          <CardContent className="space-y-3 px-5">
            <div className="flex items-center justify-between">
              <Badge variant="outline">คน</Badge>
              <span className="text-sm font-medium">{p.due}</span>
            </div>
            <div>
              <p className="text-xl font-semibold">{p.from} <span className="font-normal text-muted-foreground">· {p.who}</span></p>
              <p className="text-xs text-muted-foreground">{p.box}</p>
            </div>
            <p className="text-lg">{p.ask}</p>
            <Separator />
            <p className="text-xs text-muted-foreground">AI ร่างคำตอบ · แตะเพื่อแก้ไข</p>
            <Textarea defaultValue={p.draft} rows={2} />
            <a className="inline-flex items-center gap-1 text-sm text-muted-foreground underline underline-offset-4">ดูใน Gmail <ExternalLink className="size-3" /></a>
          </CardContent>
        </Card>
      </Stack>
      <p className="mt-6 text-center text-xs text-muted-foreground">ปัดซ้าย ไว้ทีหลัง · ปัดขึ้น แก้ร่าง · ปัดขวา ส่งร่างนี้</p>
      <Thumb l="ไว้ทีหลัง" u="แก้ร่าง" r="ส่งร่างนี้" mark="3" />
    </div>
  )
}

function SenderCard() {
  const s = SENDERS[0]
  return (
    <div className="min-h-dvh pb-32">
      <Top left={DECISIONS - 3} />
      <Stack>
        <Card className="gap-3 py-5" data-mark="4">
          <CardContent className="space-y-3 px-5">
            <div className="flex items-center justify-between">
              <Badge variant="outline">ผู้ส่งอัตโนมัติ · {s.kind}</Badge>
              <span className="text-sm">AI แนะนำ: ลบเสมอ</span>
            </div>
            <p className="text-xl font-semibold">{s.from} <span className="font-normal text-muted-foreground">· {s.n} ฉบับ</span></p>
            <ul className="space-y-1 text-sm">
              {s.mails.map((m) => <li key={m}>{m}</li>)}
              <li className="text-muted-foreground">อีก {s.n - s.mails.length} ฉบับ</li>
            </ul>
            <p className="text-xs text-muted-foreground">เลือกครั้งเดียว ครั้งหน้าจัดให้เอง</p>
          </CardContent>
        </Card>
      </Stack>
      <div className="mx-4 mt-6 flex items-center justify-between text-sm">
        <span className="text-muted-foreground">ส่งร่างให้ คุณนิด แล้ว</span>
        <Button variant="ghost" className="h-11"><Undo2 /> ย้อน</Button>
      </div>
      <Thumb l="ลบเสมอ" u="ให้ดู" r="เก็บเสมอ" mark="5" />
    </div>
  )
}

function Done() {
  return (
    <div className="min-h-dvh pb-8">
      <Top left={0} />
      <div className="mx-4 mt-6 space-y-4">
        <Card className="py-4" data-mark="6"><CardContent className="space-y-2 px-5">
          <p className="font-semibold">เรียบร้อยแล้ว</p>
          <p className="text-sm">ส่งร่าง 2 · ไว้ทีหลัง 1 · ลบ 11 ฉบับ · เก็บ 6 ฉบับ</p>
          <p className="text-xs text-muted-foreground">ทุกปัดทำทันที ไม่ต้องกดส่งทั้งชุด</p>
        </CardContent></Card>
        <div>
          <p className="mb-2 text-sm font-semibold">แจ้งเตือนที่มีประโยชน์ <span className="font-normal text-muted-foreground">สรุปและจัดเก็บให้</span></p>
          <Card className="py-2" data-mark="7"><CardContent className="px-5">
            {FACTS.map((f, i) => (
              <div key={f.id}>{i > 0 && <Separator />}
                <div className="flex items-center justify-between py-2 text-sm">
                  <span><span className="text-muted-foreground">{f.from} · </span>{f.fact}</span>
                  {f.look ? <Badge>ต้องดู</Badge> : <ExternalLink className="size-3 text-muted-foreground" />}
                </div>
              </div>
            ))}
          </CardContent></Card>
        </div>
        <Button variant="outline" className="h-11 w-full">ดูเรื่องที่ไว้ทีหลัง 1</Button>
      </div>
    </div>
  )
}

function Fetching() {
  return (
    <div className="min-h-dvh">
      <Top left={0} busy />
      <div className="mx-4 mt-4"><Skeleton className="h-80 w-full rounded-xl" /></div>
    </div>
  )
}

export const SCREENS = [
  { id: 'person', Screen: PersonCard },
  { id: 'sender', Screen: SenderCard },
  { id: 'done', Screen: Done },
  { id: 'fetching', Screen: Fetching },
]
