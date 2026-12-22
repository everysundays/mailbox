import { useEffect, useEffectEvent, useState } from "react"
import { thaiDay } from "@/mail/day"

interface LoadedPage {
  loadedDay: string
}

function isWriting() {
  return [...document.querySelectorAll("textarea")].some((field) => field.value !== "")
}

export function useFreshPage<TPage extends LoadedPage>(opened: TPage, load: () => Promise<TPage>) {
  const [fresh, setFresh] = useState<{ opened: TPage; page: TPage }>()
  const page = fresh?.opened === opened ? fresh.page : opened

  const look = useEffectEvent(async () => {
    if (document.visibilityState !== "visible" || thaiDay(Date.now()) === page.loadedDay) return
    try {
      const next = await load()
      if (!isWriting()) setFresh({ opened, page: next })
    } catch (cause) {
      console.error(new Error("loading the mail page of the new day failed", { cause }))
    }
  })
  useEffect(() => {
    const onVisible = () => void look()
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [])

  return page
}
