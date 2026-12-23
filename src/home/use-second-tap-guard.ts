import { useEffect, useRef } from "react"
import type { MouseEvent } from "react"
import { DOUBLE_TAP_MS } from "@/config"

export function useSecondTapGuard(shown: string | number | boolean) {
  const shownAt = useRef(0)
  useEffect(() => {
    shownAt.current = Date.now()
  }, [shown])

  return (event: MouseEvent) => {
    if (Date.now() - shownAt.current >= DOUBLE_TAP_MS) return
    event.preventDefault()
    event.stopPropagation()
  }
}
