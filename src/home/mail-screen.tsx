import type { ComponentProps } from "react"
import { HomeScreen } from "@/home/home-screen"
import { MailEmpty } from "@/home/mail-empty"

export function MailScreen(props: ComponentProps<typeof HomeScreen>) {
  if (props.data.accounts.length === 0) return <MailEmpty />
  return <HomeScreen {...props} />
}
