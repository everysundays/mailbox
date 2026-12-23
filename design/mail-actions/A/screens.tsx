import { Actions, Card, CardContent, Compose, Header, LOW, LowHead, MAILS, Mark, Row, Tabs, Who } from "./base"
import { Separator } from "@/components/ui/separator"
function Item({ m, reply, low, mark }: any) {
  const row = <Actions on={reply ? "ตอบกลับ" : ""} low={low} />
  return (
    <Card className="gap-3 py-4"><CardContent className="space-y-3 px-4">
      <Who m={m} />
      <p className="text-base leading-relaxed">{m.sum}</p>
      {mark ? <Mark n={mark}>{row}</Mark> : row}
      {reply && <Compose />}
    </CardContent></Card>
  )
}
function Page({ reply }: any) {
  return (
    <div className="bg-muted/40"><Header />
      <main className="space-y-3 px-3 pt-3 pb-4">
        <Item m={MAILS[0]} reply={reply} mark={reply ? 2 : 1} />
        <Item m={MAILS[1]} />
        <Item m={MAILS[2]} />
        {!reply && <><LowHead />
        <Mark n={3}><Card className="py-1"><CardContent className="px-4"><Row m={LOW[0]} /><Separator /><Row m={LOW[1]} /></CardContent></Card></Mark></>}
      </main><Tabs />
    </div>
  )
}
export const SCREENS = [{ id: "main", Screen: () => <Page /> }, { id: "reply", Screen: () => <Page reply /> }]
