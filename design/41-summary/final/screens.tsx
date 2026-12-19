import { Button } from '@/components/ui/button'
import { Actions, Box, Header, Mark, PEOPLE, Reply, Screen } from './base'

function Person({ p, i, open }: { p: (typeof PEOPLE)[number]; i: number; open: boolean }) {
  const sum = <p className="text-base leading-relaxed">{p.sum}</p>
  const actions = <Actions send="ส่งร่างนี้" primary={open ? undefined : <Button className="h-11 flex-1">ตอบ</Button>} />
  return (
    <Box>
      <div><p className="text-xl font-semibold">{p.from}</p><p className="text-base text-muted-foreground">{p.account}</p></div>
      {i === 0 && !open ? <Mark n={1}>{sum}</Mark> : sum}
      {open && <Mark n={3} className="space-y-2"><Reply /></Mark>}
      {i === 0 && !open ? <Mark n={2}>{actions}</Mark> : actions}
    </Box>
  )
}

function page(openFirst: boolean) {
  return function MailPage() {
    return (
      <Screen tab="mail" header={<Header title="คน 3" line="ใช้อยู่ 5 กล่อง · เงียบ 2" />} apply={<Button className="h-11 w-full">ใช้ตามนี้ และจำไว้</Button>}>
        {PEOPLE.map((p, i) => (
          <Person key={p.from} p={p} i={i} open={openFirst && i === 0} />
        ))}
      </Screen>
    )
  }
}

export const SCREENS = [{ id: 'mail', Screen: page(false) }, { id: 'mail-reply', Screen: page(true) }]
