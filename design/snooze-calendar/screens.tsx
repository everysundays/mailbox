import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

const DAYS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"]
const TODAY = 20
const FIRST = 2

function Mark({ n, children, className = "" }: any) {
  return (
    <div className={"relative rounded-xl outline-2 outline-offset-4 outline-orange-500 " + className}>
      <span className="absolute -top-4 -left-3 z-10 grid size-6 place-items-center rounded-full bg-orange-500 text-sm font-bold text-white">{n}</span>
      {children}
    </div>
  )
}

function Month({ picked }: { picked?: number }) {
  return (
    <div>
      <p className="py-2 text-center text-base font-medium">ธันวาคม 2569</p>
      <div className="grid grid-cols-7 text-center">
        {DAYS.map((d) => (<span key={d} className="py-1 text-sm text-muted-foreground">{d}</span>))}
        {Array.from({ length: FIRST }, (_, i) => (<span key={"b" + i} />))}
        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
          <Button key={d} variant={d === picked ? "default" : "ghost"} disabled={d <= TODAY} className="h-11 text-base">{d}</Button>
        ))}
      </div>
    </div>
  )
}

function Mail({ from, account, ask, children }: any) {
  return (
    <Card className="gap-3 py-4">
      <CardContent className="space-y-2 px-4">
        <div>
          <p className="text-xl font-semibold">{from}</p>
          <p className="text-base text-muted-foreground">{account}</p>
        </div>
        <p className="text-base leading-relaxed">{ask}</p>
        {children ?? (
          <div className="flex gap-2">
            <Button className="h-11 flex-1">ตอบ</Button>
            <Button variant="outline" className="h-11">ไว้ทีหลัง</Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

const ONE = { from: "สมชาย ใจดี", account: "me@example.com", ask: "ขอนัดคุยเรื่องแบบบ้านสัปดาห์หน้า" }
const TWO = { from: "มาลี ศรีสุข", account: "work@example.com", ask: "ส่งใบเสนอราคาให้ดู รอคำตอบ" }

function Sheet() {
  return (
    <div className="relative min-h-screen bg-background text-foreground">
      <div className="space-y-3 p-4">
        <h1 className="text-2xl font-bold">เมล</h1>
        <Mail {...ONE} />
        <Mail {...TWO} />
      </div>
      <div className="fixed inset-0 bg-black/30" />
      <div className="fixed inset-x-0 bottom-0 rounded-t-xl border-t bg-popover p-4 pt-6">
        <Mark n={1}>
          <p className="text-center text-lg font-semibold">เลือกวันที่ต้องการกลับมาดู</p>
          <p className="text-center text-base text-muted-foreground">{ONE.from}</p>
          <Month />
        </Mark>
        <Button variant="outline" className="mt-3 h-11 w-full">ยกเลิก</Button>
      </div>
    </div>
  )
}
export const SCREENS = [{ id: "main", Screen: Sheet }]
