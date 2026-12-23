export const FINANCE_PATH = "/money"

export function financeKindPath(slug: string) {
  return `${FINANCE_PATH}/${slug}`
}
