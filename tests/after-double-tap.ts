import { vi } from "vitest"
import { DOUBLE_TAP_MS } from "@/config"

export function waitOutDoubleTap() {
  vi.setSystemTime(Date.now() + DOUBLE_TAP_MS)
}
