import { ChevronRight, Ellipsis, Inbox, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Page } from './shared'

function MailEmpty() {
  // กลางกล่องที่ 40% ของกล่อง วางบนจุด 40% ของจอ (ความสูงกล่อง ~ 200 → top = 0.4*844 - 0.4*200 = 258)
  return (
    <Page tab="mail" mark="1">
      <header className="px-4 pt-4"><h1 className="text-2xl font-semibold">เมล</h1></header>
      <div className="absolute inset-x-0 flex flex-col items-center gap-3 px-8 text-center" style={{ top: 258 }} data-mark="2">
        <Inbox className="size-10 text-muted-foreground" />
        <p className="text-base font-medium">ยังไม่มีบัญชีเมล</p>
        <p className="text-sm text-muted-foreground">เพิ่มบัญชี Gmail ที่หน้าตั้งค่า แล้วเมลทุกบัญชีจะมารวมที่นี่</p>
        <Button className="h-11 px-6">ไปตั้งค่า</Button>
      </div>
    </Page>
  )
}

function Clear() {
  return (
    <Page tab="clear">
      <header className="px-4 pt-4"><h1 className="text-2xl font-semibold">เคลียร์</h1></header>
      <main className="space-y-3 px-3 pt-4">
        <Card className="py-4" data-mark="3">
          <CardContent className="flex items-center justify-between gap-2 px-4">
            <div className="text-sm"><p className="font-medium">ล้าง archive</p><p className="text-muted-foreground">ยังเหลือ 1,240 ฉบับ</p></div>
            <Button variant="outline" className="h-11">เริ่มล้าง</Button>
          </CardContent>
        </Card>
        <Card className="py-4" data-mark="4">
          <CardContent className="space-y-3 px-4">
            <div className="flex items-baseline justify-between"><p className="text-sm font-medium">เอกสารการเงิน</p><span className="text-xs text-muted-foreground">สรุปและจัดเก็บให้</span></div>
            <div className="rounded-md border p-3 text-sm"><p className="text-xs font-semibold">ต้องดู</p><p>กรุงศรี · ใบแจ้งยอดบัตร ครบกำหนด 25 ธ.ค.</p></div>
            <a className="flex min-h-11 items-center justify-between text-sm"><span>จัดเก็บเอกสารการเงินแล้ว 592 ฉบับ · ค้นหาได้</span><ChevronRight className="size-4" /></a>
          </CardContent>
        </Card>
      </main>
    </Page>
  )
}

const ACCOUNTS = [
  { address: 'home@gmail.com', state: 'ใช้อยู่' },
  { address: 'work@gmail.com', state: 'ใช้อยู่' },
  { address: 'shop@gmail.com', state: 'เงียบ' },
  { address: 'old@gmail.com', state: 'หลุดล็อกอิน', login: true },
]

function Settings() {
  return (
    <Page tab="settings">
      <header className="px-4 pt-4"><h1 className="text-2xl font-semibold">ตั้งค่า</h1></header>
      <div className="flex items-baseline justify-between px-4 pt-5 pb-2"><h2 className="text-base font-semibold">บัญชีเมล 4</h2></div>
      <main className="space-y-3 px-3">
        <Card className="py-0">
          <CardContent className="px-4">
            {ACCOUNTS.map((a, i) => (
              <div key={a.address}>
                {i > 0 && <Separator />}
                <div className="flex items-center gap-2 py-2">
                  <div className="min-w-0 flex-1 text-sm"><p className="truncate">{a.address}</p><p className="text-xs text-muted-foreground">{a.state}</p></div>
                  {a.login && <Button variant="outline" className="h-11">ล็อกอิน</Button>}
                  <Button variant="ghost" size="icon" className="size-11" aria-label="จัดการบัญชี" data-mark={i === 2 ? '5' : undefined}><Ellipsis /></Button>
                </div>
                {i === 2 && (
                  <div className="mb-3 space-y-3 rounded-md border p-3 text-sm" data-mark="6">
                    <p className="font-medium">เอา shop@gmail.com ออกจาก mailbox?</p>
                    <p className="text-muted-foreground">mailbox จะเลิกดึงเมลบัญชีนี้ เมลใน Gmail ยังอยู่ครบ</p>
                    <div className="flex gap-2"><Button variant="destructive" className="h-11 flex-1">เอาออก</Button><Button variant="outline" className="h-11 flex-1">ยกเลิก</Button></div>
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
        <Button variant="outline" className="h-11 w-full bg-background" data-mark="7"><Plus />เพิ่มบัญชีเมล</Button>
      </main>
    </Page>
  )
}

export const SCREENS = [
  { id: '1-mail-empty', Screen: MailEmpty },
  { id: '2-clear', Screen: Clear },
  { id: '3-settings', Screen: Settings },
]
