import { useSyncExternalStore } from "react"
import type { ComponentProps } from "react"
import { gmailUrlForDevice } from "@/mail/gmail-link"

const subscribe = () => () => {}

export function GmailAnchor({ href, ...props }: ComponentProps<"a"> & { href: string }) {
  const deviceHref = useSyncExternalStore(
    subscribe,
    () => gmailUrlForDevice(href, navigator.userAgent),
    () => href
  )
  return <a {...props} href={deviceHref} target="_blank" rel="noreferrer" />
}
