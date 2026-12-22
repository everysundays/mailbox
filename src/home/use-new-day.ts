import { useEffect, useEffectEvent } from "react"
import { thaiDay } from "@/mail/day"

export function useNewDay(loadedDay: string, onNewDay: () => void) {
  const look = useEffectEvent(() => {
    if (document.visibilityState === "visible" && thaiDay(Date.now()) !== loadedDay) onNewDay()
  })
  useEffect(() => {
    document.addEventListener("visibilitychange", look)
    return () => document.removeEventListener("visibilitychange", look)
  }, [])
}
