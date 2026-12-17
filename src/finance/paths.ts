export const HOME_PATH = "/"
export const FINANCE_PATH = "/money"
export const GMAIL_SEARCH_URL = "https://mail.google.com/mail/#search/"

export function financeKindPath(slug: string) {
  return `${FINANCE_PATH}/${slug}`
}

export function gmailSearchUrl(text: string) {
  return `${GMAIL_SEARCH_URL}${encodeURIComponent(text.trim())}`
}
