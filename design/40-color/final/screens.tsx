import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ACCOUNTS, Actions, AddAccount, Box, Header, Mark, PEOPLE, Reply, Screen } from './base'

const BLUE = { '--primary': '#2E6FD6', '--primary-foreground': '#ffffff', '--bar': '#0b2540', '--bar-fg': '#ffffff', '--bar-on': '#ffffff', '--bar-off': '#8ea3bd' } as React.CSSProperties
const BOXES = ['#7c3aed', '#2E6FD6', '#0B7F6A', '#b45309']

function Band({ title, line }: { title: string; line?: string }) {
  return (
    <div className="bg-[#0b2540] pb-4 text-white [&_*]:text-white">
      <Header title={title} line={line} />
    </div>
  )
}

function mail(openFirst: boolean) {
  return function MailPage() {
    return (
      <Screen tab="mail" style={BLUE} header={<Band title="คน 3" line="ใช้อยู่ 5 กล่อง · เงียบ 2" />} apply={<Button className="h-11 w-full">ใช้ตามนี้ และจำไว้</Button>}>
        {PEOPLE.map((p, i) => {
          const open = openFirst && i === 0
          return (
            <Box key={p.from}>
              <div>
                <p className="text-xl font-semibold">{p.from}</p>
                <span className="inline-block rounded-full px-3 py-0.5 text-base text-white" style={{ background: BOXES[p.box] }}>{p.account}</span>
              </div>
              <p className="text-base leading-relaxed">{p.sum}</p>
              {open && <Reply />}
              <Actions send="ส่งร่างนี้" primary={open ? undefined : <Button className="h-11 flex-1">ตอบ</Button>} />
            </Box>
          )
        })}
      </Screen>
    )
  }
}

function SettingsPage() {
  return (
    <Screen tab="settings" style={BLUE} header={<Band title="ตั้งค่า" />}>
      <div className="flex items-center justify-between px-1">
        <h2 className="font-semibold">บัญชีเมล 4</h2>
        <AddAccount />
      </div>
      <Card className="gap-0 py-0">
        {ACCOUNTS.map((a, i) => (
          <div key={a.address} className="flex items-center gap-3 border-b px-4 py-3 last:border-0">
            <span className="size-3 rounded-full" style={{ background: BOXES[i], opacity: a.live ? 1 : 0.45 }} />
            <div className="min-w-0 flex-1">
              <p className="break-all">{a.address}</p>
              <p className="text-xs text-muted-foreground">{a.live ? 'ใช้อยู่' : 'เงียบ'}</p>
            </div>
            <span className="text-sm">เอาออก</span>
          </div>
        ))}
      </Card>
    </Screen>
  )
}

export const SCREENS = [{ id: 'mail', Screen: mail(false) }, { id: 'mail-reply', Screen: mail(true) }, { id: 'settings', Screen: SettingsPage }]
