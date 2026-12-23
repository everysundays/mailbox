const GMAIL_URL = "https://mail.google.com/mail/"
const ACCOUNT_PARAM = "authuser"
const THREAD_VIEW = "#all/"
const SEARCH_VIEW = "#search/"
const MOBILE_THREAD_VIEW = "#cv/All%20Mail/"
const MOBILE_SEARCH_VIEW = "#tl/search/"
const ANDROID = /Android/
const SCHEME_NO_APP_OPENS = "mailbox-browser-only"

export function gmailThreadUrl(account: string, threadId: string) {
  return `${GMAIL_URL}?${ACCOUNT_PARAM}=${encodeURIComponent(account)}${THREAD_VIEW}${threadId}`
}

export function gmailSearchUrl(text: string) {
  return `${GMAIL_URL}${SEARCH_VIEW}${encodeURIComponent(text.trim())}`
}

export function gmailUrlForDevice(url: string, userAgent: string) {
  if (!ANDROID.test(userAgent)) return url
  const mobileUrl = url.replace(THREAD_VIEW, MOBILE_THREAD_VIEW).replace(SEARCH_VIEW, MOBILE_SEARCH_VIEW)
  return stayInBrowser(mobileUrl)
}

function stayInBrowser(url: string) {
  return `intent://open/#Intent;scheme=${SCHEME_NO_APP_OPENS};S.browser_fallback_url=${encodeURIComponent(url)};end`
}
