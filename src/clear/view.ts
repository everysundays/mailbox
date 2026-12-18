export const CLEAR_VIEWS = ["archive", "money"] as const

export type ClearView = (typeof CLEAR_VIEWS)[number]

export const DEFAULT_CLEAR_VIEW: ClearView = "archive"

export interface ClearSearch {
  view: ClearView
}

export function isClearView(value: unknown): value is ClearView {
  return CLEAR_VIEWS.includes(value as ClearView)
}

export function validateClearSearch(search: Record<string, unknown>): ClearSearch {
  return { view: isClearView(search.view) ? search.view : DEFAULT_CLEAR_VIEW }
}
