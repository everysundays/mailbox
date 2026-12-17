import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Item, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ExternalLink } from 'lucide-react'
import { BOXES, CHOICES, DAY, GROUPS, MAILS, TOTAL, type Mail } from './data'

function Top({ busy }: { busy?: boolean }) {
  return (
    <header className="sticky top-0 z-10 border-b bg-background px-4 pt-4 pb-3" data-mark="1">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">เมลใหม่ {busy ? '…' : TOTAL} ฉบับ</h1>
        <span className="text-sm text-muted-foreground">{DAY}</span>
      </div>
      {busy ? (
        <div className="mt-2 flex items-center gap-2 text-sm"><Spinner /> กำลังดึงเมล 3/5 กล่อง</div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          {BOXES.map((b) =>
            b.off ? (
              <Badge key={b.name} variant="outline" className="shrink-0 border-dashed">{b.name} · ต่อไม่ได้: {b.off}</Badge>
            ) : (
              <Badge key={b.name} variant="secondary" className="shrink-0">{b.name} {b.n}</Badge>
            ),
          )}
        </div>
      )}
    </header>
  )
}

function Row({ m }: { m: Mail }) {
  return (
    <div className="py-3">
      <Item className="p-0">
        <ItemContent>
          <ItemTitle className="w-full justify-between">
            <span>{m.from}{m.who && <span className="font-normal text-muted-foreground"> · {m.who}</span>}</span>
            <span className="text-xs font-normal text-muted-foreground">{m.box}</span>
          </ItemTitle>
          <ItemDescription className="text-foreground">{m.summary}</ItemDescription>
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">{m.due ?? ''}</span>
            <a className="inline-flex items-center gap-1 text-muted-foreground underline underline-offset-4">ดูใน Gmail <ExternalLink className="size-3" /></a>
          </div>
        </ItemContent>
      </Item>
      <ToggleGroup type="single" variant="outline" spacing={0} value={m.choice ?? ''} className="mt-2 w-full" data-mark={m.id === 'm1' ? '2' : undefined}>
        {CHOICES.map((c) => (
          <ToggleGroupItem key={c.v} value={c.v} className="h-11 flex-1">{c.t}</ToggleGroupItem>
        ))}
      </ToggleGroup>
      {m.choice === 'reply' && (
        <Textarea className="mt-2" defaultValue={m.draft} placeholder="จะตอบว่าอะไร สั้นๆ ก็ได้ · ว่างไว้ให้ AI ร่างเอง" />
      )}
    </div>
  )
}

function Group({ g, t, n }: (typeof GROUPS)[number]) {
  const rows = MAILS.filter((m) => m.group === g)
  return (
    <Card className="gap-0 py-3">
      <CardHeader className="px-4">
        <CardTitle className="text-lg">{t} <span className="text-muted-foreground">{n}</span></CardTitle>
        {g !== 'reply' && (
          <CardAction data-mark={g === 'ack' ? '3' : undefined}>
            <ButtonGroup aria-label="ที่ยังไม่ได้เลือก">
              <Button variant="outline" size="sm" className="h-11">เก็บที่เหลือ</Button>
              <Button variant="outline" size="sm" className="h-11">ลบที่เหลือ</Button>
            </ButtonGroup>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="px-4">
        {rows.map((m, i) => (
          <div key={m.id}>{i > 0 && <Separator />}<Row m={m} /></div>
        ))}
        {n > rows.length && (
          <><Separator /><Button variant="ghost" className="mt-2 h-11 w-full">ดูอีก {n - rows.length} ฉบับ</Button></>
        )}
      </CardContent>
    </Card>
  )
}

function Bottom({ sending }: { sending?: boolean }) {
  return (
    <footer className="sticky bottom-0 z-10 border-t bg-background px-4 pt-3 pb-4" data-mark="4">
      {sending ? (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm"><Spinner /> กำลังทำคำสั่ง 14/22</div>
          <Progress value={64} />
        </div>
      ) : (
        <>
          <p className="mb-2 text-sm text-muted-foreground">ตอบ 1 · เก็บ 1 · ลบ 1 · ยังไม่ได้เลือก 20</p>
          <Button className="h-12 w-full text-base">ส่งคำสั่งให้ AI</Button>
        </>
      )}
    </footer>
  )
}

function Home({ sending }: { sending?: boolean }) {
  return (
    <div className="min-h-dvh bg-muted/40">
      <Top />
      <main className="space-y-3 p-3">{GROUPS.map((g) => <Group key={g.g} {...g} />)}</main>
      <Bottom sending={sending} />
    </div>
  )
}

function Fetching() {
  return (
    <div className="min-h-dvh bg-muted/40">
      <Top busy />
      <main className="space-y-3 p-3">
        {[0, 1].map((k) => (
          <Card key={k} className="gap-3 px-4 py-4">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-11 w-full" />
          </Card>
        ))}
      </main>
    </div>
  )
}

export const SCREENS = [
  { id: 'home', Screen: () => <Home /> },
  { id: 'fetching', Screen: Fetching },
  { id: 'sending', Screen: () => <Home sending /> },
]
