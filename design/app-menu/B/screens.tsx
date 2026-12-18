import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Page } from './shared'

function MailEmpty() {
  return (
    <Page tab="mail" mark="1">
      <header className="px-4 pt-4"><h1 className="text-2xl font-semibold">เมล</h1><p className="mt-1 text-xs text-muted-foreground">ยังไม่มีบัญชีเมล</p></header>
      <main className="px-3 pt-3">
        <Card className="py-4" data-mark="2">
          <CardContent className="space-y-3 px-4 text-sm">
            <p className="font-medium">เพิ่มบัญชี Gmail ก่อน แล้วเมลทุกบัญชีจะมารวมที่นี่</p>
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground"><li>ไปตั้งค่า</li><li>กดเพิ่มบัญชีเมล แล้วล็อกอิน Google</li></ol>
            <Button className="h-11 w-full">ไปตั้งค่า</Button>
          </CardContent>
        </Card>
      </main>
    </Page>
  )
}

const SENDERS = [
  { name: 'LinkedIn', n: 214, kind: 'แจ้งเตือน' },
  { name: 'บัตรเครดิตกรุงศรี', n: 96, kind: 'โฆษณา' },
  { name: 'Domestika', n: 41, kind: 'newsletter' },
]

function Clear() {
  return (
    <Page tab="clear">
      <header className="px-4 pt-4"><h1 className="text-2xl font-semibold">เคลียร์</h1></header>
      <div className="mx-3 mt-3 grid grid-cols-2 rounded-lg border bg-background p-1 text-sm" data-mark="3">
        <span className="flex h-10 items-center justify-center rounded-md bg-muted font-semibold">ล้าง archive 1,240</span>
        <span className="flex h-10 items-center justify-center text-muted-foreground">เอกสารการเงิน 592</span>
      </div>
      <p className="px-4 pt-3 pb-2 text-xs text-muted-foreground">เรียงผู้ส่งตามจำนวน · กันไว้ไม่ลบ: ใบเสร็จ ภาษี โอนเงิน ธนาคาร</p>
      <main className="px-3" data-mark="4">
        <Card className="py-0"><CardContent className="px-4">
          {SENDERS.map((s, i) => (
            <div key={s.name}>{i > 0 && <Separator />}
              <div className="flex items-center gap-2 py-3 text-sm">
                <div className="min-w-0 flex-1"><p className="font-medium">{s.name}</p><p className="text-xs text-muted-foreground">{s.kind} · {s.n} ฉบับ</p></div>
                <Button variant="outline" className="h-11">ลบ {s.n} + ลบเสมอ</Button>
              </div>
            </div>
          ))}
        </CardContent></Card>
      </main>
    </Page>
  )
}

const ACCOUNTS = [
  { address: 'home@gmail.com', sign: '●', state: 'ใช้อยู่' },
  { address: 'work@gmail.com', sign: '●', state: 'ใช้อยู่' },
  { address: 'shop@gmail.com', sign: '○', state: 'เงียบ' },
  { address: 'old@gmail.com', sign: '!', state: 'หลุดล็อกอิน', login: true },
]

function Settings() {
  return (
    <Page tab="settings">
      <header className="px-4 pt-4"><h1 className="text-2xl font-semibold">ตั้งค่า</h1></header>
      <div className="flex items-center justify-between px-4 pt-4 pb-2"><h2 className="text-base font-semibold">บัญชีเมล 4</h2>
        <Button variant="outline" className="h-11 bg-background" data-mark="7"><Plus />เพิ่มบัญชีเมล</Button></div>
      <main className="px-3">
        <Card className="py-0"><CardContent className="px-4">
          {ACCOUNTS.map((a, i) => (
            <div key={a.address}>{i > 0 && <Separator />}
              <div className="flex items-center gap-3 py-2 text-sm">
                <span className="w-4 text-center font-semibold" aria-label={a.state}>{a.sign}</span>
                <div className="min-w-0 flex-1"><p className="truncate">{a.address}</p><p className="text-xs text-muted-foreground">{a.state}</p></div>
                {a.login ? <Button variant="outline" className="h-11">ล็อกอิน</Button> : <Button variant="ghost" className="h-11" data-mark={i === 2 ? '5' : undefined}>เอาออก</Button>}
              </div>
            </div>
          ))}
        </CardContent></Card>
      </main>
      <div className="fixed inset-0 z-40 bg-black/40" />
      <div className="fixed inset-x-0 bottom-0 z-50 space-y-3 rounded-t-xl bg-background px-4 pt-5 pb-8 text-sm" data-mark="6">
        <div className="mx-auto mb-2 h-1.5 w-12 rounded-full bg-muted" />
        <p className="text-base font-semibold">เอา shop@gmail.com ออกจาก mailbox?</p>
        <p className="text-muted-foreground">mailbox จะเลิกดึงเมลบัญชีนี้ เมลใน Gmail ยังอยู่ครบ</p>
        <Button variant="destructive" className="h-11 w-full">เอาออก</Button>
        <Button variant="outline" className="h-11 w-full">ยกเลิก</Button>
      </div>
    </Page>
  )
}

export const SCREENS = [
  { id: '1-mail-empty', Screen: MailEmpty },
  { id: '2-clear', Screen: Clear },
  { id: '3-settings', Screen: Settings },
]
