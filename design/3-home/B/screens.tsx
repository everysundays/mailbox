import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerFooter, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { BOXES, CHOICES, DAY, GROUPS, MAILS, TOTAL, type Mail } from './data'

const label = (m: Mail) => CHOICES.find((c) => c.v === m.choice)?.t ?? 'เลือก'

function Boxes({ busy }: { busy?: boolean }) {
  return (
    <ul className="divide-y rounded-lg border text-sm" data-mark="1">
      {BOXES.map((b, i) => (
        <li key={b.name} className="flex items-center justify-between px-3 py-2">
          <span>{b.name}</span>
          {busy && i >= 3 ? <span className="flex items-center gap-1 text-muted-foreground"><Spinner className="size-3" /> กำลังดึง</span>
            : b.off ? <span className="text-muted-foreground">ต่อไม่ได้: {b.off}</span>
            : <span className="tabular-nums">{b.n}</span>}
        </li>
      ))}
    </ul>
  )
}

function Row({ m, open }: { m: Mail; open?: boolean }) {
  return (
    <div className="py-3">
      <Item className="items-start p-0">
        <ItemContent>
          <ItemTitle>{m.from}{m.who && <span className="font-normal text-muted-foreground"> · {m.who}</span>}</ItemTitle>
          <ItemDescription className="text-foreground">{m.summary}</ItemDescription>
          <div className="flex gap-3 text-xs text-muted-foreground">
            <span>{m.box}</span>
            {m.due && <span className="font-medium text-foreground">{m.due}</span>}
            <a className="inline-flex items-center gap-1 underline underline-offset-4">ดูใน Gmail <ExternalLink className="size-3" /></a>
          </div>
        </ItemContent>
        <ItemActions>
          <DropdownMenu open={open} modal={false}>
            <DropdownMenuTrigger asChild>
              <Button variant={m.choice ? 'default' : 'outline'} className="h-11 w-24 justify-between" data-mark={open ? '3' : undefined}>
                {label(m)} <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuRadioGroup value={m.choice ?? ''}>
                {CHOICES.map((c) => <DropdownMenuRadioItem key={c.v} value={c.v} className="h-11">{c.t}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </ItemActions>
      </Item>
      {m.choice === 'reply' && <Textarea className="mt-2" defaultValue="รับทราบครับ ขอบคุณ" placeholder="จะตอบว่าอะไร สั้นๆ ก็ได้ · ว่างไว้ให้ AI ร่างเอง" />}
    </div>
  )
}

const ACK: Mail[] = MAILS.filter((m) => m.group === 'ack').map((m) => (m.id === 'm5' ? { ...m, choice: 'reply' } : m))

function Home({ busy, menu = true, bar = true }: { busy?: boolean; menu?: boolean; bar?: boolean }) {
  return (
    <div className="min-h-dvh pb-28">
      <header className="space-y-3 px-4 pt-4">
        <div className="flex items-baseline justify-between">
          <h1 className="text-2xl font-semibold">เมลใหม่ {busy ? '…' : TOTAL} ฉบับ</h1>
          <span className="text-sm text-muted-foreground">{DAY}</span>
        </div>
        <Boxes busy={busy} />
      </header>
      <Tabs defaultValue="ack" className="mt-4">
        <TabsList className="mx-4 grid w-[calc(100%-2rem)] grid-cols-3 group-data-horizontal/tabs:h-20" data-mark="2">
          {GROUPS.map((g) => (
            <TabsTrigger key={g.g} value={g.g} className="flex h-full flex-col gap-0">
              <span className="text-2xl font-semibold tabular-nums">{busy ? '–' : g.n}</span>
              <span className="text-xs">{g.t}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="ack" className="px-4">
          {busy ? (
            <div className="space-y-3 pt-3">{[0, 1, 2].map((k) => <Skeleton key={k} className="h-16 w-full" />)}</div>
          ) : (
            <>
              <div className="flex items-center justify-between py-2 text-sm">
                <span className="text-muted-foreground">ที่ยังไม่ได้เลือก</span>
                <span className="flex gap-2"><Button variant="outline" size="sm" className="h-11">เก็บที่เหลือ</Button><Button variant="outline" size="sm" className="h-11">ลบที่เหลือ</Button></span>
              </div>
              <Separator />
              {ACK.map((m, i) => <div key={m.id}>{i > 0 && <Separator />}<Row m={m} open={menu && m.id === 'm4'} /></div>)}
              <Separator />
              <Button variant="ghost" className="mt-2 h-11 w-full">ดูอีก 6 ฉบับ</Button>
            </>
          )}
        </TabsContent>
      </Tabs>
      {!busy && bar && (
        <div className="fixed inset-x-4 bottom-4" data-mark="4">
          <Button className="h-12 w-full justify-between px-4 text-base">ส่งคำสั่งให้ AI <Badge variant="secondary">4 ฉบับ</Badge></Button>
        </div>
      )}
    </div>
  )
}

function Sending() {
  return (
    <div className="min-h-dvh">
      <Home menu={false} bar={false} />
      <Drawer open modal={false}>
        <DrawerContent data-mark="5">
          <DrawerHeader className="text-left md:text-left">
            <DrawerTitle>ส่งคำสั่งให้ AI</DrawerTitle>
          </DrawerHeader>
          <div className="space-y-3 px-4">
            <ul className="divide-y rounded-lg border text-sm">
              {[['ตอบ', 2], ['เก็บ', 1], ['ลบ', 1], ['ยังไม่ได้เลือก', 19]].map(([t, n]) => (
                <li key={t} className="flex justify-between px-3 py-2"><span>{t}</span><span className="tabular-nums">{n}</span></li>
              ))}
            </ul>
            <div className="flex items-center gap-2 text-sm"><Spinner /> กำลังทำคำสั่ง 2/4</div>
            <Progress value={50} />
          </div>
          <DrawerFooter><Button variant="outline" className="h-11">ปิดและทำงานต่อเบื้องหลัง</Button></DrawerFooter>
        </DrawerContent>
      </Drawer>
    </div>
  )
}

export const SCREENS = [
  { id: 'home', Screen: () => <Home /> },
  { id: 'fetching', Screen: () => <Home busy /> },
  { id: 'sending', Screen: Sending },
]
