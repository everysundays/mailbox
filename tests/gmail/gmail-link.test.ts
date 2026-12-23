import { expect, test } from "vitest"
import { createFixtureSource } from "@/mail/fixtures"
import { gmailSearchUrl, gmailThreadUrl, gmailUrlForDevice } from "@/mail/gmail-link"

test("a gmail thread link selects the account by its address", () => {
  expect(gmailThreadUrl("someone@example.test", "18c0ffee")).toBe(
    "https://mail.google.com/mail/?authuser=someone%40example.test#all/18c0ffee"
  )
})

test("an account address with characters that need encoding stays one parameter", () => {
  expect(gmailThreadUrl("me+shop&x=1@example.test", "abc")).toBe(
    "https://mail.google.com/mail/?authuser=me%2Bshop%26x%3D1%40example.test#all/abc"
  )
})

test("fixture person cards and finance documents link to gmail with their own account", async () => {
  const source = createFixtureSource()
  const links = [...(await source.peopleMails()), ...(await source.financeDocuments({}))]
  expect(links.length).toBeGreaterThan(0)
  links.forEach(({ account, gmailUrl }) =>
    expect(new URL(gmailUrl).searchParams.get("authuser")).toBe(account)
  )
})

const ANDROID_PHONE = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36"
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36"

const NO_APP_OPENS = /^intent:\/\/open\/#Intent;scheme=mailbox-browser-only;S\.browser_fallback_url=([^;#]+);end$/

function pageInBrowser(link: string) {
  expect(link).toMatch(NO_APP_OPENS)
  return decodeURIComponent(link.match(NO_APP_OPENS)![1])
}

test("on android a mail opens on that mail in the browser, through a link no app can take", () => {
  const link = gmailUrlForDevice(gmailThreadUrl("someone@example.test", "18c0ffee"), ANDROID_PHONE)
  expect(pageInBrowser(link)).toBe(
    "https://mail.google.com/mail/?authuser=someone%40example.test#cv/All%20Mail/18c0ffee"
  )
  expect(new URL(link).href).toBe(link)
})

test("on android a search opens on its results, whatever was typed", () => {
  const link = gmailUrlForDevice(gmailSearchUrl(" a;b#Intent;end #all/ "), ANDROID_PHONE)
  expect(pageInBrowser(link)).toBe(
    "https://mail.google.com/mail/#tl/search/a%3Bb%23Intent%3Bend%20%23all%2F"
  )
})

test("on a computer the links stay as they are", () => {
  const thread = gmailThreadUrl("someone@example.test", "18c0ffee")
  expect(gmailUrlForDevice(thread, MAC)).toBe(thread)
  expect(gmailUrlForDevice(gmailSearchUrl("ร้าน"), MAC)).toBe(
    `https://mail.google.com/mail/#search/${encodeURIComponent("ร้าน")}`
  )
})
