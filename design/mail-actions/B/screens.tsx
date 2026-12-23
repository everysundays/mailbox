import { Actions, Card, CardContent, Compose, Header, LOW, LowHead, MAILS, Mark, Row, Tabs, Who } from "./base"
import { Separator } from "@/components/ui/separator"
function Page({ reply }: any) {
  return (
    <div className="flex min-h-[940px] flex-col bg-muted/40"><Header />
      <main className="flex-1 space-y-3 px-3 pt-4 pb-4">
        <Mark n={reply ? 2 : 1}><Card className="border-2 border-primary py-4"><CardContent className="space-y-3 px-4">
          <Who m={MAILS[0]} /><p className="text-base leading-relaxed">{MAILS[0].sum}</p>{reply && <Compose />}
        </CardContent></Card></Mark>
        <Card className="py-1"><CardContent className="px-4"><Row m={MAILS[1]} /><Separator /><Row m={MAILS[2]} /></CardContent></Card>
        <LowHead />
        <Card className="py-1"><CardContent className="px-4"><Row m={LOW[0]} /><Separator /><Row m={LOW[1]} /></CardContent></Card>
      </main>
      <div className="border-t bg-background px-3 py-2">{reply ? <Actions bar on="ตอบกลับ" /> : <Mark n={3}><Actions bar /></Mark>}</div>
      <Tabs />
    </div>
  )
}
export const SCREENS = [{ id: "main", Screen: () => <Page /> }, { id: "reply", Screen: () => <Page reply /> }]
