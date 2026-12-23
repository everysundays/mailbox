import { ArrowDown, ArrowUp, Clock, ExternalLink, Mail, Reply, Settings, Trash2, Brush } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"

export const MAILS = [
  { name: "คุณแพรว", account: "me@example.com", tone: "bg-[#2f6fd6]", sum: "ขอเลื่อนประชุมจากวันพุธเป็นวันศุกร์บ่ายสอง และขอให้ส่งสไลด์ให้ดูก่อนหนึ่งวัน" },
  { name: "Alpha Academy", account: "work@example.com", tone: "bg-[#7c3aed]", sum: "ขอให้ตอบแบบสอบถามสั้นๆ เพื่อติดตามผลหลังจบหลักสูตร" },
  { name: "คุณต้น", account: "work@example.com", tone: "bg-[#7c3aed]", sum: "ส่งใบเสนอราคารุ่นแก้ไขมาให้ดู ขอคำตอบภายในวันจันทร์" },
]
export const LOW = [
  { name: "ร้านเฟอร์นิเจอร์", account: "me@example.com", tone: "bg-[#2f6fd6]", sum: "แจ้งว่าข้อมูลลูกค้าบางส่วนรั่ว ขอให้ระวังข้อความแปลกๆ" },
  { name: "นิติบุคคล", account: "me@example.com", tone: "bg-[#2f6fd6]", sum: "แจ้งล้างถังน้ำวันเสาร์ น้ำหยุดไหลช่วงเช้า" },
]
export function Mark({ n, children }: any) {
  return (
    <div className="relative rounded-lg outline-2 outline-offset-4 outline-orange-500">
      <span className="absolute -top-4 -left-3 z-10 grid size-7 place-items-center rounded-full bg-orange-500 text-base font-bold text-white">{n}</span>
      {children}
    </div>
  )
}
export function Actions({ on, low, bar }: any) {
  const items = [
    [Trash2, "ลบ"],
    [Reply, "ตอบกลับ"],
    [ExternalLink, "ไปดู"],
    low ? [ArrowUp, "เพิ่ม priority"] : [ArrowDown, "ลด priority"],
    [Clock, "snooze"],
  ] as any
  return (
    <div className={`grid grid-cols-5 ${bar ? "" : "divide-x rounded-lg border"}`}>
      {items.map(([Icon, word]: any) => (
        <div key={word} className={`flex h-15 flex-col items-center justify-center gap-1 ${on === word ? "bg-primary text-primary-foreground" : ""}`}>
          <Icon className="size-5" />
          <span className="text-[11px] whitespace-nowrap">{word}</span>
        </div>
      ))}
    </div>
  )
}
export function Who({ m }: any) {
  return (
    <div>
      <p className="text-xl font-semibold">{m.name}</p>
      <p className={`inline-block rounded-full px-3 py-0.5 text-base text-white ${m.tone}`}>{m.account}</p>
    </div>
  )
}
export function Compose() {
  return (
    <div className="space-y-2">
      <div className="rounded-md border-2 border-primary px-3 py-2 text-base">ศุกร์ได้</div>
      <p className="rounded-md bg-muted px-3 py-2 text-base">วันศุกร์บ่ายสองได้ครับ เดี๋ยวส่งสไลด์ให้ดูก่อนวันพฤหัส</p>
      <div className="grid h-11 place-items-center rounded-lg bg-primary text-sm font-medium text-primary-foreground">ส่งร่างนี้</div>
    </div>
  )
}
export function Header() {
  return (
    <header className="bg-bar px-4 pt-8 pb-4 text-bar-foreground">
      <div className="flex items-baseline justify-between"><h1 className="text-2xl font-semibold">เมล 3</h1><span className="text-sm">พ. 23 ธ.ค.</span></div>
      <p className="mt-1 text-xs">ใช้อยู่ 7 กล่อง · เงียบ 0</p>
    </header>
  )
}
export function Tabs() {
  return (
    <nav className="grid grid-cols-3 bg-bar py-2 text-bar-foreground">
      {([[Mail, "เมล"], [Brush, "เคลียร์"], [Settings, "ตั้งค่า"]] as any).map(([I, w]: any, i: number) => (
        <div key={w} className={`flex flex-col items-center gap-1 text-xs ${i ? "opacity-60" : "font-semibold"}`}><I className="size-6" />{w}</div>
      ))}
    </nav>
  )
}
export function LowHead() {
  return <h2 className="px-1 pt-4 pb-1 text-base font-semibold">priority ต่ำ 2</h2>
}
export function Row({ m }: any) {
  return (
    <div className="py-3">
      <p className="text-base font-semibold">{m.name}</p>
      <p className="truncate text-sm text-muted-foreground">{m.sum}</p>
    </div>
  )
}
export { Card, CardContent }
