import { Button } from '@/components/ui/button'
import { Actions, Box, Header, Mark, PEOPLE, Reply, Screen } from './base'

function MailPage() {
  return (
    <Screen tab="mail" header={<Header title="คน 3" line="ใช้อยู่ 5 กล่อง · เงียบ 2" />} apply={<Button className="h-11 w-full">ใช้ตามนี้ และจำไว้</Button>}>
      {PEOPLE.map((p, i) => (
        <Box key={p.from}>
          <p className="font-semibold">{p.from} <span className="text-xs font-normal text-muted-foreground">· {p.account}</span></p>
          {i === 0 ? <Mark n={1}><p>{p.sum}</p></Mark> : <p>{p.sum}</p>}
          {i === 0 ? <Mark n={2} className="space-y-2"><Reply /></Mark> : <Reply />}
          <Actions send="ส่งร่างนี้" />
        </Box>
      ))}
    </Screen>
  )
}

export const SCREENS = [{ id: 'mail', Screen: MailPage }]
