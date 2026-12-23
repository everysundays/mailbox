import { useRef } from "react"
import type { MouseEvent } from "react"
import { DOUBLE_TAP_MS, DOUBLE_TAP_PX } from "@/config"

interface Tap {
  at: number
  x: number
  y: number
  pressed: Element | null
}

function isSecondTapOnSomethingElse(tap: Tap, before: Tap) {
  return (
    tap.at - before.at < DOUBLE_TAP_MS &&
    Math.hypot(tap.x - before.x, tap.y - before.y) <= DOUBLE_TAP_PX &&
    tap.pressed !== before.pressed
  )
}

export function useOneTap() {
  const last = useRef<Tap>(undefined)

  return (event: MouseEvent) => {
    const target = event.target as Element
    const isFinger = event.detail > 0
    if (!isFinger || !event.currentTarget.contains(target)) return
    const tap = { at: Date.now(), x: event.clientX, y: event.clientY, pressed: target.closest("button, a, textarea") }
    const before = last.current
    if (before && isSecondTapOnSomethingElse(tap, before)) {
      last.current = { ...tap, pressed: before.pressed }
      event.preventDefault()
      event.stopPropagation()
      return
    }
    last.current = tap
  }
}
