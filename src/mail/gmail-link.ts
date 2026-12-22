const GMAIL_URL = "https://mail.google.com/mail/"
const ACCOUNT_PARAM = "authuser"
const THREAD_VIEW = "#all/"

export function gmailThreadUrl(account: string, threadId: string) {
  return `${GMAIL_URL}?${ACCOUNT_PARAM}=${encodeURIComponent(account)}${THREAD_VIEW}${threadId}`
}
