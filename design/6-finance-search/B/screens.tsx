import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { ChevronLeft, ExternalLink, Search } from 'lucide-react'
import { LOOK, RESULTS, TYPES } from './data'

function Head({ t }: { t: string }) {
  return <header className="flex items-center gap-1 px-2 pt-3"><Button variant="ghost" size="icon" className="size-11"><ChevronLeft /></Button><h1 className="text-xl font-semibold">{t}</h1></header>
}

function Shelf() {
  return (
    <div className="min-h-dvh bg-muted/40 pb-6">
      <Head t="เอกสารการเงิน" />
      <div className="mx-3 mt-2 rounded-xl border-2 border-foreground bg-background p-4" data-mark="1">
        <p className="text-xs font-medium">ต้องดู</p>
        <p className="mt-1 text-lg font-semibold">{LOOK[0].fact}</p>
        <p className="text-xs text-muted-foreground">{LOOK[0].from} · {LOOK[0].box}</p>
      </div>
      <div className="mx-3 mt-3 grid grid-cols-2 gap-3" data-mark="2">
        {TYPES.map((t) => (
          <Card key={t.t} className="gap-1 py-4"><CardContent className="px-4">
            <p className="text-sm text-muted-foreground">{t.t}</p>
            <p className="text-3xl font-semibold tabular-nums">{t.n}</p>
            <p className="mt-1 truncate text-xs text-muted-foreground">ล่าสุด {t.last}</p>
          </CardContent></Card>
        ))}
      </div>
      <div className="relative mx-3 mt-4" data-mark="3">
        <Search className="absolute top-3.5 left-3 size-4 text-muted-foreground" />
        <Input className="h-11 bg-background pl-9" placeholder="ค้นร้าน ผู้ส่ง หรือจำนวนเงิน" />
      </div>
    </div>
  )
}

function Shelf2() {
  const rows = RESULTS.flatMap((m) => m.rows.filter((r) => r.t === 'ใบเสร็จ').map((r) => ({ ...r, month: m.month })))
  return (
    <div className="min-h-dvh bg-muted/40 pb-6">
      <Head t="ใบเสร็จ 467" />
      <div className="relative mx-3 mt-2"><Search className="absolute top-3.5 left-3 size-4 text-muted-foreground" /><Input className="h-11 bg-background pl-9" placeholder="ค้นในใบเสร็จ" /></div>
      <Card className="mx-3 mt-3 py-0" data-mark="4"><CardContent className="px-4">
        {rows.map((r, j) => (
          <div key={j}>{j > 0 && <Separator />}
            <div className="flex items-center gap-2 py-2.5 text-sm">
              <div className="min-w-0 flex-1"><p className="truncate"><span className="text-muted-foreground">{r.from} · </span>{r.fact}</p><p className="text-xs text-muted-foreground">{r.day} · {r.box}</p></div>
              <Button variant="ghost" size="icon" className="size-11" aria-label="ดูใน Gmail"><ExternalLink /></Button>
            </div>
          </div>
        ))}
      </CardContent></Card>
      <p className="mx-4 mt-3 text-xs text-muted-foreground" data-mark="5">ไม่พบที่หา? ค้นใน Gmail ด้วยคำเดิม</p>
    </div>
  )
}

export const SCREENS = [{ id: 'shelf', Screen: Shelf }, { id: 'list', Screen: Shelf2 }]
