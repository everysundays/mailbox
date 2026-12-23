import { useRef } from "react"
import type { MouseEvent } from "react"
import { DOUBLE_TAP_MS, DOUBLE_TAP_PX } from "@/config"

export function useOneTap() {
  const last = useRef({ at: 0, x: 0, y: 0 })

  return (event: MouseEvent) => {
    const isFinger = event.detail > 0
    if (!isFinger || !event.currentTarget.contains(event.target as Node)) return
    const tap = { at: Date.now(), x: event.clientX, y: event.clientY }
    const { at, x, y } = last.current
    last.current = tap
    if (tap.at - at >= DOUBLE_TAP_MS || Math.hypot(tap.x - x, tap.y - y) > DOUBLE_TAP_PX) return
    event.preventDefault()
    event.stopPropagation()
  }
}
