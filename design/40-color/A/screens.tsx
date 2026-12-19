import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ACCOUNTS, Actions, AddAccount, Box, Header, Mark, PEOPLE, Reply, Screen } from './base'

const GREEN = { '--primary': '#0B7F6A', '--primary-foreground': '#ffffff', '--bar': '#fcfcfc', '--bar-fg': '#171717', '--bar-on': '#0B7F6A', '--bar-off': '#737373' } as React.CSSProperties

function MailPage() {
  return (
    <Screen tab="mail" style={GREEN} header={<Header title="คน 3" line="ใช้อยู่ 5 กล่อง · เงียบ 2" />} apply={<Button className="h-11 w-full">ใช้ตามนี้ และจำไว้</Button>}>
      {PEOPLE.slice(0, 2).map((p, i) => (
        <Box key={p.from}>
          <p className="font-semibold break-all">{p.from} <span className="font-normal text-muted-foreground">· {p.account}</span></p>
          <p className="truncate">{p.raw}</p>
          <Reply />
          {i === 0 ? <Mark n={1}><Actions send="ส่งร่างนี้" /></Mark> : <Actions send="ส่งร่างนี้" />}
        </Box>
      ))}
    </Screen>
  )
}

function SettingsPage() {
  return (
    <Screen tab="settings" style={GREEN} header={<Header title="ตั้งค่า" />}>
      <div className="flex items-center justify-between px-1">
        <h2 className="font-semibold">บัญชีเมล 4</h2>
        <AddAccount />
      </div>
      <Card className="gap-0 py-0">
        {ACCOUNTS.map((a) => (
          <div key={a.address} className="flex items-center gap-3 border-b px-4 py-3 last:border-0">
            <span className={'size-2 rounded-full ' + (a.live ? 'bg-primary' : 'border border-muted-foreground')} />
            <div className="min-w-0 flex-1">
              <p className="break-all">{a.address}</p>
              <p className={'text-xs ' + (a.live ? 'font-medium text-primary' : 'text-muted-foreground')}>{a.live ? 'ใช้อยู่' : 'เงียบ'}</p>
            </div>
            <span className="text-sm">เอาออก</span>
          </div>
        ))}
      </Card>
    </Screen>
  )
}

export const SCREENS = [{ id: 'mail', Screen: MailPage }, { id: 'settings', Screen: SettingsPage }]
