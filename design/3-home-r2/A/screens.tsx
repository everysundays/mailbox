import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ChevronDown, ChevronUp, ExternalLink } from 'lucide-react'
import { DAY, FACTS, OFF, PEOPLE, REMEMBERED, RULES, SENDERS, TOTAL } from './data'

const H = ({ t, n, note, mark }: { t: string; n: number; note?: string; mark?: string }) => (
  <div className="flex items-baseline justify-between px-1 pt-5 pb-2" data-mark={mark}>
    <h2 className="text-lg font-semibold">{t} <span className="text-muted-foreground">{n}</span></h2>
    {note && <span className="text-xs text-muted-foreground">{note}</span>}
  </div>
)

function Top({ busy }: { busy?: boolean }) {
  return (
    <header className="px-4 pt-4">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">เมลใหม่ {busy ? '…' : TOTAL} ฉบับ</h1>
        <span className="text-sm text-muted-foreground">{DAY}</span>
      </div>
      {busy ? (
        <p className="mt-1 flex items-center gap-2 text-sm"><Spinner /> กำลังดึงเมล 3/5 กล่อง</p>
      ) : (
        <p className="mt-1 text-sm">{OFF.box} ต่อไม่ได้: {OFF.why} · <a className="underline underline-offset-4">ล็อกอิน</a></p>
      )}
    </header>
  )
}

function Person({ p, first }: { p: (typeof PEOPLE)[number]; first?: boolean }) {
  return (
    <Card className="gap-3 py-4">
      <CardContent className="space-y-2 px-4">
        <div className="flex items-baseline justify-between">
          <span className="font-semibold">{p.from} <span className="font-normal text-muted-foreground">· {p.who}</span></span>
          <span className="text-xs font-medium">{p.due ?? ''}</span>
        </div>
        <p>{p.ask}</p>
        <Textarea defaultValue={p.draft} className="min-h-0 text-sm" rows={2} data-mark={first ? '2' : undefined} />
        <div className="flex gap-2">
          <Button className="h-11 flex-1">ส่งร่างนี้</Button>
          <Button variant="outline" className="h-11">ไว้ทีหลัง</Button>
          <Button variant="ghost" size="icon" className="size-11" aria-label="ดูใน Gmail"><ExternalLink /></Button>
        </div>
      </CardContent>
    </Card>
  )
}

function Sender({ s, open, mark }: { s: (typeof SENDERS)[number]; open?: boolean; mark?: string }) {
  return (
    <div className="py-3">
      <Item className="p-0">
        <ItemContent>
          <ItemTitle>{s.from} <span className="font-normal text-muted-foreground">· {s.n} ฉบับ</span>
            {!s.rule && <Badge variant="outline" className="ml-1">ผู้ส่งใหม่</Badge>}
          </ItemTitle>
          <ItemDescription>{s.kind} · {s.last}</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button variant="ghost" size="icon" className="size-11" aria-label="ดูทุกฉบับ">{open ? <ChevronUp /> : <ChevronDown />}</Button>
        </ItemActions>
      </Item>
      {open && (
        <ul className="mt-2 space-y-1 border-l pl-3 text-sm text-muted-foreground">
          {s.mails.map((m) => <li key={m} className="flex justify-between"><span>{m}</span><ExternalLink className="size-3" /></li>)}
          <li>อีก {s.n - s.mails.length} ฉบับ</li>
        </ul>
      )}
      <ToggleGroup type="single" variant="outline" spacing={0} value={s.rule ?? ''} className="mt-2 w-full" data-mark={mark}>
        {RULES.map((r) => <ToggleGroupItem key={r.v} value={r.v} className="h-11 flex-1">{r.t}</ToggleGroupItem>)}
      </ToggleGroup>
    </div>
  )
}

function Home({ openSender }: { openSender?: boolean }) {
  return (
    <div className="min-h-dvh bg-muted/40">
      <Top />
      <main className="px-3 pb-4">
        <H t="คน" n={PEOPLE.length} note="AI ร่างตอบไว้แล้ว" mark="1" />
        <div className="space-y-3">{PEOPLE.map((p, i) => <Person key={p.id} p={p} first={i === 0} />)}</div>

        <H t="แจ้งเตือนที่มีประโยชน์" n={FACTS.length} note="สรุปและจัดเก็บให้" mark="3" />
        <Card className="py-2"><CardContent className="px-4">
          {FACTS.map((f, i) => (
            <div key={f.id}>{i > 0 && <Separator />}
              <div className="flex items-center justify-between py-2">
                <span className="text-sm"><span className="text-muted-foreground">{f.from} · </span>{f.fact}</span>
                {f.look ? <Badge>ต้องดู</Badge> : <ExternalLink className="size-3 text-muted-foreground" />}
              </div>
            </div>
          ))}
        </CardContent></Card>

        <H t="ผู้ส่งอัตโนมัติ" n={SENDERS.length} note={`${SENDERS.reduce((a, s) => a + s.n, 0)} ฉบับ · ตัดสินครั้งเดียว จำไว้`} mark="4" />
        <Card className="py-1"><CardContent className="px-4">
          {SENDERS.map((s, i) => <div key={s.id}>{i > 0 && <Separator />}<Sender s={s} open={openSender && i === 0} mark={i === 3 ? '5' : undefined} /></div>)}
        </CardContent></Card>
        <p className="px-1 pt-3 text-xs text-muted-foreground">จำไว้แล้ว {REMEMBERED.senders} ผู้ส่ง · วันนี้จัดให้เอง {REMEMBERED.mails} ฉบับ</p>
      </main>
      <footer className="sticky bottom-0 border-t bg-background px-4 pt-3 pb-4" data-mark="6">
        <p className="mb-2 text-sm text-muted-foreground">ลบ 11 · เก็บ 2 · ให้ดู 0 · ยังไม่ได้เลือก 1 ผู้ส่ง</p>
        <Button className="h-12 w-full text-base">ใช้ตามนี้ และจำไว้</Button>
      </footer>
    </div>
  )
}

function Fetching() {
  return (
    <div className="min-h-dvh bg-muted/40">
      <Top busy />
      <main className="space-y-3 px-3 pt-5">
        {[0, 1].map((k) => <Card key={k} className="gap-3 px-4 py-4"><Skeleton className="h-5 w-24" /><Skeleton className="h-4 w-full" /><Skeleton className="h-12 w-full" /><Skeleton className="h-11 w-full" /></Card>)}
      </main>
    </div>
  )
}

export const SCREENS = [
  { id: 'home', Screen: () => <Home /> },
  { id: 'sender-open', Screen: () => <Home openSender /> },
  { id: 'fetching', Screen: Fetching },
]
