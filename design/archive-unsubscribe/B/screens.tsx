import { MailX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Separator } from '@/components/ui/separator'
import { Page } from '../shared'

function Row({ name, n, kind, unread, accounts, sub }: { name: string; n: string; kind: string; unread: string; accounts: string; sub: boolean }) {
  return (
    <div className="py-4">
      <p className="min-w-0 font-medium">{name}</p>
      <p className="text-5xl font-semibold tabular-nums">{n}<span className="ml-2 text-base font-normal text-muted-foreground">ฉบับ</span></p>
      <p className="mt-1 text-xs text-muted-foreground">{kind} · ยังไม่อ่าน {unread} · {accounts}</p>
      <div className="mt-3 flex gap-2">
        {sub
          ? <Button className="h-11 flex-1" data-mark="1"><MailX />เลิกรับ + ลบ {n}</Button>
          : <Button className="h-11 flex-1">ลบ {n} + ลบเสมอ</Button>}
        <Button variant="outline" className="h-11">ดูก่อน</Button>
        <Button variant="ghost" className="h-11">ข้าม</Button>
      </div>
    </div>
  )
}

function Archive() {
  return (
    <Page>
      <Card className="mx-3 mt-3 py-1"><CardContent className="px-4">
        <Row name="LinkedIn" n="214" kind="แจ้งเตือน" unread="198" accounts="ส่งเข้า 2 บัญชี" sub />
        <Separator />
        <Row name="Domestika" n="41" kind="จดหมายข่าว" unread="41" accounts="ส่งเข้า 1 บัญชี" sub={false} />
      </CardContent></Card>
      <div className="fixed inset-0 z-40 bg-black/50" />
      <div className="fixed inset-x-0 bottom-0 z-50 rounded-t-xl border-t bg-background pb-6" data-mark="2">
        <div className="mx-auto mt-3 h-1.5 w-12 rounded-full bg-muted" />
        <div className="px-4 pt-3">
          <p className="text-lg font-semibold">เลิกรับ LinkedIn</p>
          <p className="text-sm text-muted-foreground">ส่งเข้า 2 บัญชี เลือกบัญชีที่จะเลิกรับ</p>
          <div className="mt-3 space-y-1">
            {[['home@example.com', 'เลิกรับได้ทันที'], ['work@example.com', 'เลิกรับได้ทันที']].map(([a, w]) => (
              <label key={a} className="flex h-12 items-center gap-3"><Checkbox className="size-5" checked /><span className="min-w-0 flex-1 truncate">{a}</span><span className="shrink-0 text-xs text-muted-foreground">{w}</span></label>
            ))}
          </div>
          <label className="mt-2 flex h-12 items-center gap-3 border-t pt-2" data-mark="3"><Checkbox className="size-5" checked /><span>ลบ 214 ฉบับที่ค้างอยู่</span></label>
        </div>
        <div className="px-4 pt-2"><Button className="h-12 w-full text-base" data-mark="4">เลิกรับ 2 บัญชี + ลบ 214</Button></div>
      </div>
    </Page>
  )
}

export const SCREENS = [{ id: 'sheet', Screen: Archive }]
