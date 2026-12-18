import type { ClearView } from "@/clear/view"

export const MAIL_PATH = "/"
export const CLEAR_PATH = "/clear"
export const SETTINGS_PATH = "/settings"

export function clearViewPath(view: ClearView) {
  return `${CLEAR_PATH}?view=${view}`
}
