import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ACCOUNTS, Actions, AddAccount, Box, Header, Mark, PEOPLE, Reply, Screen } from './base'

const BLUE = { '--primary': '#2E6FD6', '--primary-foreground': '#ffffff', '--bar': '#0b2540', '--bar-fg': '#ffffff', '--bar-on': '#ffffff', '--bar-off': '#8ea3bd' } as React.CSSProperties
const BOXES = ['#7c3aed', '#2E6FD6', '#0F9C78', '#c2620a']

function Band({ title, line }: { title: string; line?: string }) {
  return (
    <div className="bg-[#0b2540] pb-4 text-white [&_*]:text-white">
      <Header title={title} line={line} />
    </div>
  )
}

function MailPage() {
  return (
    <Screen tab="mail" style={BLUE} header={<Band title="คน 3" line="ใช้อยู่ 5 กล่อง · เงียบ 2" />} apply={<Button className="h-11 w-full">ใช้ตามนี้ และจำไว้</Button>}>
      {PEOPLE.slice(0, 2).map((p, i) => {
        const chip = (
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            {p.from}
            <span className="rounded-full px-2 py-0.5 text-xs font-medium text-white" style={{ background: BOXES[p.box] }}>{p.account}</span>
          </p>
        )
        return (
          <Box key={p.from}>
            {i === 0 ? <Mark n={1}>{chip}</Mark> : chip}
            <p className="truncate">{p.raw}</p>
            <Reply />
            <Actions send="ส่งร่างนี้" />
          </Box>
        )
      })}
    </Screen>
  )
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

export const SCREENS = [{ id: 'mail', Screen: MailPage }, { id: 'settings', Screen: SettingsPage }]
