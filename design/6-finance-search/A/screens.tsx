import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ChevronLeft, ExternalLink, Search } from 'lucide-react'
import { LOOK, RESULTS, TYPES } from './data'

function Line({ r }: { r: { from: string; fact: string; day: string; box: string } }) {
  return (
    <div className="flex items-center gap-2 py-2.5 text-sm">
      <div className="min-w-0 flex-1"><p className="truncate"><span className="text-muted-foreground">{r.from} · </span>{r.fact}</p><p className="text-xs text-muted-foreground">{r.day} · {r.box}</p></div>
      <Button variant="ghost" size="icon" className="size-11" aria-label="ดูใน Gmail"><ExternalLink /></Button>
    </div>
  )
}

function Page({ q, none }: { q?: string; none?: boolean }) {
  return (
    <div className="min-h-dvh bg-muted/40 pb-6">
      <header className="flex items-center gap-1 px-2 pt-3"><Button variant="ghost" size="icon" className="size-11"><ChevronLeft /></Button><h1 className="text-xl font-semibold">เอกสารการเงิน</h1></header>
      <div className="relative mx-3 mt-2" data-mark={q ? undefined : '1'}>
        <Search className="absolute top-3.5 left-3 size-4 text-muted-foreground" />
        <Input className="h-11 bg-background pl-9" placeholder="ค้นร้าน ผู้ส่ง หรือจำนวนเงิน" defaultValue={q} />
      </div>
      <ToggleGroup type="multiple" variant="outline" spacing={4} className="mx-3 mt-2 flex-wrap justify-start" data-mark={q ? undefined : '2'}>
        {TYPES.map((t) => <ToggleGroupItem key={t.t} value={t.t} className="h-9 px-3 text-xs">{t.t} {t.n}</ToggleGroupItem>)}
      </ToggleGroup>
      {none ? (
        <div className="mx-3 mt-6 space-y-3 text-center" data-mark="5">
          <p>ไม่พบ "{q}"</p>
          <Button variant="outline" className="h-11">ค้น "{q}" ใน Gmail</Button>
        </div>
      ) : (
        <>
          <p className="px-4 pt-4 pb-2 text-sm font-semibold" data-mark="3">ต้องดู</p>
          <Card className="mx-3 py-0"><CardContent className="px-4">{LOOK.map((r) => <div key={r.fact} className="flex items-center"><div className="flex-1"><Line r={r} /></div><Badge>ต้องดู</Badge></div>)}</CardContent></Card>
          {RESULTS.map((m, i) => (
            <div key={m.month}>
              <p className="px-4 pt-4 pb-2 text-sm font-semibold" data-mark={i === 0 ? '4' : undefined}>{m.month}</p>
              <Card className="mx-3 py-0"><CardContent className="px-4">{m.rows.map((r, j) => <div key={j}>{j > 0 && <Separator />}<Line r={r} /></div>)}</CardContent></Card>
            </div>
          ))}
        </>
      )}
    </div>
  )
}

export const SCREENS = [{ id: 'search', Screen: () => <Page /> }, { id: 'none', Screen: () => <Page q="ค่าเช่า" none /> }]
