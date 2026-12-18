import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Page } from '../shared'

function Row({ name, n, kind, unread, accounts, way, main, mark }: { name: string; n: string; kind: string; unread: string; accounts: string; way: string; main: string; mark?: string }) {
  return (
    <div className="py-4">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 font-medium">{name}</p>
        <span className="shrink-0 text-xs text-muted-foreground" data-mark={mark ? String(Number(mark) + 1) : undefined}>{way}</span>
      </div>
      <p className="text-5xl font-semibold tabular-nums">{n}<span className="ml-2 text-base font-normal text-muted-foreground">ฉบับ</span></p>
      <p className="mt-1 text-xs text-muted-foreground">{kind} · ยังไม่อ่าน {unread} · {accounts}</p>
      <div className="mt-3 flex gap-2">
        <Button className="h-11 flex-1" data-mark={mark}>{main}</Button>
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
        <div className="flex items-center justify-between gap-2 py-3 text-sm text-muted-foreground" data-mark="3">
          <span><Check className="mr-1 inline size-4" />ลบ IMC Institute 58 ฉบับ + เลิกรับ 1 บัญชี</span>
          <Button variant="ghost" className="h-11">ย้อน</Button>
        </div>
        <Separator />
        <Row name="LinkedIn" n="214" kind="แจ้งเตือน" unread="198" accounts="ส่งเข้า 2 บัญชี" way="เลิกรับได้ทันที" main="ลบ 214 + เลิกรับ" mark="1" />
        <Separator />
        <Row name="Domestika" n="41" kind="จดหมายข่าว" unread="41" accounts="ส่งเข้า 1 บัญชี" way="ต้องเปิดลิงก์เอง" main="ลบ 41 + ลบเสมอ" mark="4" />
      </CardContent></Card>
    </Page>
  )
}

export const SCREENS = [{ id: 'archive', Screen: Archive }]
