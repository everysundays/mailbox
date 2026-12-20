import { ArrowLeft, ChevronDown, ChevronRight, ChevronUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"

const SENDERS = [
  { name: "Figma", count: 3, subject: "New features in Dev Mode" },
  { name: "Agoda", count: 12, subject: "ส่วนลดสิ้นปี เชียงใหม่" },
  { name: "SCB Easy", count: 5, subject: "รายการเคลื่อนไหวบัญชี" },
]
const MAILS = [
  { date: "20 ธ.ค.", subject: "New features in Dev Mode", sum: "Dev Mode ดูความต่างของแบบแต่ละรุ่นได้แล้ว" },
  { date: "12 ธ.ค.", subject: "Your December invoice", sum: "ใบเรียกเก็บเงินเดือนธันวาคม US$15" },
  { date: "2 ธ.ค.", subject: "Config 2027 is open", sum: "เปิดลงทะเบียนงานสัมมนาประจำปี" },
]

function Mark({ n, children }: any) {
  return (
    <div className="relative rounded-xl outline-2 outline-offset-2 outline-orange-500">
      <span className="absolute -top-3 -left-3 z-10 grid size-6 place-items-center rounded-full bg-orange-500 text-sm font-bold text-white">{n}</span>
      {children}
    </div>
  )
}

function Mails() {
  return (
    <div>
      {MAILS.map((m, i) => (
        <div key={m.subject}>
          {i > 0 && <Separator />}
          <div className="space-y-1 py-3">
            <div className="flex justify-between gap-2">
              <p className="min-w-0 text-base font-medium">{m.subject}</p>
              <p className="shrink-0 text-sm text-muted-foreground">{m.date}</p>
            </div>
            <p className="text-base leading-relaxed text-muted-foreground">{m.sum}</p>
            <p className="text-sm underline">ดูใน Gmail</p>
          </div>
        </div>
      ))}
    </div>
  )
}

function Choices() {
  return (
    <div className="space-y-2">
      <Button variant="outline" className="h-11 w-full">บุคคล</Button>
      <p className="text-sm text-muted-foreground">จดหมายข่าว</p>
      <div className="flex gap-2">
        <Button variant="outline" className="h-11 flex-1">เก็บไว้</Button>
        <Button variant="outline" className="h-11 flex-1">ลบและยกเลิกการรับ</Button>
      </div>
    </div>
  )
}

function Row({ s, open }: any) {
  const Icon = open === undefined ? ChevronRight : open ? ChevronUp : ChevronDown
  return (
    <div className="flex items-center gap-2 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold">{s.name} <span className="font-normal text-muted-foreground">· {s.count} ฉบับ</span></p>
        <p className="truncate text-sm text-muted-foreground">{s.subject}</p>
      </div>
      <Icon className="size-5 text-muted-foreground" />
    </div>
  )
}

function Page() {
  return (
    <div className="min-h-screen space-y-3 bg-background p-4 text-foreground">
      <h1 className="text-2xl font-bold">เมล</h1>
      <h2 className="text-base font-semibold">ผู้ส่งใหม่ 3</h2>
      <Card className="py-1">
        <CardContent className="px-4">
          <Mark n={1}>
            <div className="px-1">
              <Row s={SENDERS[0]} open />
              <Separator />
              <Mails />
              <div className="pb-3"><Choices /></div>
            </div>
          </Mark>
          <Separator />
          <Row s={SENDERS[1]} open={false} />
          <Separator />
          <Row s={SENDERS[2]} open={false} />
        </CardContent>
      </Card>
    </div>
  )
}
export const SCREENS = [{ id: "main", Screen: Page }]
